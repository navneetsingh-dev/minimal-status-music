'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.opus',
  '.m4a',
  '.aac',
  '.wma',
  '.webm',
]);

const ANIM_FRAMES = ['▁', '▃', '▅', '▇', '▅', '▃'];

function expandHome(dirPath) {
  if (!dirPath) return '';
  if (dirPath === '~') return os.homedir();
  if (dirPath.startsWith('~/') || dirPath.startsWith('~\\')) {
    return path.join(os.homedir(), dirPath.slice(2));
  }
  return dirPath;
}

function getConfig() {
  const cfg = vscode.workspace.getConfiguration('statusMusic');
  const rawVolume = Number(cfg.get('volume', 100));
  const rawMaxLen = Number(cfg.get('maxNameLength', 28));
  const rawSlotSize = Number(cfg.get('slotSize', 10));
  return {
    folder: expandHome(String(cfg.get('folder', '')).trim()),
    ffplayPath: String(cfg.get('ffplayPath', 'ffplay')).trim() || 'ffplay',
    volume: Number.isFinite(rawVolume) ? Math.min(100, Math.max(0, Math.round(rawVolume))) : 100,
    maxNameLength: Number.isFinite(rawMaxLen) ? Math.min(80, Math.max(8, Math.round(rawMaxLen))) : 28,
    slotSize: Number.isFinite(rawSlotSize) ? Math.min(100, Math.max(1, Math.round(rawSlotSize))) : 10,
  };
}

function sortByName(entries) {
  entries.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );
}

function getDirMtime(dirPath) {
  if (!dirPath) return -1;
  try {
    return fs.statSync(dirPath).mtimeMs;
  } catch {
    return -1;
  }
}

function createTrackScanner(rootDir) {
  const dirStack = rootDir ? [rootDir] : [];
  const seen = new Set();
  let pendingDir = null;
  let pendingEntries = [];
  let pendingPos = 0;
  let exhausted = !rootDir;

  function loadNextBatch(limit, existingSet) {
    const batch = [];
    const skip = existingSet || seen;

    while (batch.length < limit) {
      while (pendingPos >= pendingEntries.length) {
        if (dirStack.length === 0) {
          exhausted = true;
          return batch;
        }
        const nextDir = dirStack.pop();
        let entries;
        try {
          entries = fs.readdirSync(nextDir, { withFileTypes: true });
        } catch {
          continue;
        }
        const subdirs = [];
        const files = [];
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue;
          if (entry.isDirectory()) {
            subdirs.push(entry);
          } else if (
            entry.isFile() &&
            AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
          ) {
            files.push(entry);
          }
        }
        sortByName(files);
        sortByName(subdirs);
        for (let i = subdirs.length - 1; i >= 0; i--) {
          dirStack.push(path.join(nextDir, subdirs[i].name));
        }
        pendingDir = nextDir;
        pendingEntries = files;
        pendingPos = 0;
      }

      const entry = pendingEntries[pendingPos++];
      const fullPath = path.join(pendingDir, entry.name);
      if (skip.has(fullPath)) continue;
      skip.add(fullPath);
      seen.add(fullPath);
      batch.push(fullPath);
    }

    if (pendingPos >= pendingEntries.length && dirStack.length === 0) {
      exhausted = true;
    }
    return batch;
  }

  return {
    loadNextBatch,
    isExhausted: () => exhausted,
  };
}

function trackName(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

function truncate(text, maxLen) {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1).trimEnd() + '…';
}

function activate(context) {
  let tracks = [];
  let loadedSet = new Set();
  let scanner = createTrackScanner('');
  let rootMtime = -1;
  let currentIndex = -1;
  let currentProc = null;
  let isPlaying = false;
  let isPaused = false;
  let manualStop = false;
  let animTimer = null;
  let animFrame = 0;

  const prevItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 108);
  prevItem.text = '$(chevron-left)';
  prevItem.tooltip = 'Previous Track';
  prevItem.command = 'statusMusic.prev';

  const playPauseItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 107);
  playPauseItem.command = 'statusMusic.playPause';

  const nextItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 106);
  nextItem.text = '$(chevron-right)';
  nextItem.tooltip = 'Next Track';
  nextItem.command = 'statusMusic.next';

  const nameItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 105);
  nameItem.command = 'statusMusic.pick';
/* here the animation function is written and we will wire it up ,inside
updateUI function  */
  function startAnimation() {
    if (animTimer) return;
    animTimer = setInterval(() => {
      animFrame = (animFrame + 1) % ANIM_FRAMES.length;
      updateUI();
    }, 350);
  }
  function stopAnimation() {
    if (!animTimer) return;
    clearInterval(animTimer);
    animTimer = null;
  }

  function updateUI() {
    const { folder, maxNameLength } = getConfig();
    const playingNow = isPlaying && !isPaused;
    playPauseItem.text = playingNow ? '$(debug-pause)' : '$(play)';
    playPauseItem.tooltip = playingNow ? 'Pause' : 'Play';

    if (currentIndex >= 0 && currentIndex < tracks.length) {
      const fullName = trackName(tracks[currentIndex]);
      if (playingNow) {
        startAnimation();
        nameItem.text = `${ANIM_FRAMES[animFrame]} ${truncate(fullName, maxNameLength)}`;
      } else {
        stopAnimation();
        nameItem.text = truncate(fullName, maxNameLength);
      }

      const state = isPlaying ? (isPaused ? 'Paused' : 'Playing') : 'Stopped';
      nameItem.tooltip = `${fullName} (${state}) — Click to pick track`;
    } else if (!folder) {
      stopAnimation();
      nameItem.text = 'Music';
      nameItem.tooltip = 'Click to choose music folder';
    } else if (tracks.length === 0) {
      stopAnimation();
      nameItem.text = 'No songs';
      nameItem.tooltip = `No audio files found in ${folder}`;
    } else {
      stopAnimation();
      const fullName = trackName(tracks[0]);
      nameItem.text = truncate(fullName, maxNameLength);
      nameItem.tooltip = `${fullName} — Click to pick track`;
    }

    prevItem.show();
    playPauseItem.show();
    nextItem.show();
    nameItem.show();
  }

  function loadNextSlot() {
    const { folder, slotSize } = getConfig();
    if (!folder) return 0;

    if (scanner.isExhausted()) {
      const latestMtime = getDirMtime(folder);
      if (latestMtime !== -1 && latestMtime !== rootMtime) {
        rootMtime = latestMtime;
        scanner = createTrackScanner(folder);
      } else {
        return 0;
      }
    }

    const batch = scanner.loadNextBatch(slotSize, loadedSet);
    for (const filePath of batch) {
      tracks.push(filePath);
    }
    return batch.length;
  }

  function resetLibrary() {
    const { folder } = getConfig();
    tracks = [];
    loadedSet = new Set();
    scanner = createTrackScanner(folder);
    rootMtime = getDirMtime(folder);
    loadNextSlot();
    currentIndex = tracks.length > 0 ? 0 : -1;
    updateUI();
  }

  function ensureTracks() {
    if (tracks.length === 0) {
      resetLibrary();
    }
    return tracks.length > 0;
  }

  function killCurrent() {
    const proc = currentProc;
    if (!proc) {
      isPlaying = false;
      isPaused = false;
      return;
    }
    manualStop = true;
    currentProc = null;
    isPlaying = false;
    isPaused = false;

    try {
      proc.kill('SIGKILL');
    } catch {
      // Ignore if already exited
    }
  }

  function playIndex(index) {
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }

    const wrapped = ((index % tracks.length) + tracks.length) % tracks.length;
    currentIndex = wrapped;
    const filePath = tracks[currentIndex];
    const { ffplayPath, volume } = getConfig();

    killCurrent();
    manualStop = false;

    let proc;
    try {
      proc = spawn(
        ffplayPath,
        ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', String(volume), filePath],
        { stdio: 'ignore' }
      );
    } catch (err) {
      isPlaying = false;
      isPaused = false;
      updateUI();
      vscode.window.showErrorMessage(`Status Music: failed to start ffplay (${err.message}).`);
      return;
    }

    currentProc = proc;
    isPlaying = true;
    isPaused = false;
    updateUI();

    proc.on('error', (err) => {
      if (proc !== currentProc) return;
      currentProc = null;
      isPlaying = false;
      isPaused = false;
      updateUI();
      vscode.window.showErrorMessage(`Status Music: ffplay error (${err.message}).`);
    });

    proc.on('exit', (code) => {
      if (proc !== currentProc) return;
      currentProc = null;
      isPlaying = false;
      isPaused = false;
      if (!manualStop && code === 0 && tracks.length > 0) {
        nextTrack();
      } else {
        updateUI();
      }
    });
  }

  async function pickFolder() {
    const selected = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: 'Select Music Folder',
    });
    if (!selected || selected.length === 0) return;
    const chosen = selected[0].fsPath;
    await vscode.workspace
      .getConfiguration('statusMusic')
      .update('folder', chosen, vscode.ConfigurationTarget.Global);
    killCurrent();
    resetLibrary();
  }

  function playPause() {
    if (isPlaying && currentProc) {
      if (process.platform === 'win32') {
        killCurrent();
        updateUI();
        return;
      }
      try {
        if (isPaused) {
          currentProc.kill('SIGCONT');
          isPaused = false;
        } else {
          currentProc.kill('SIGSTOP');
          isPaused = true;
        }
      } catch {
        killCurrent();
      }
      updateUI();
      return;
    }

    const { folder } = getConfig();
    if (!folder) {
      void pickFolder();
      return;
    }
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }
    playIndex(currentIndex >= 0 ? currentIndex : 0);
  }

  function nextTrack() {
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }
    const nextIdx = currentIndex + 1;
    if (nextIdx >= tracks.length) {
      loadNextSlot();
    }
    playIndex(nextIdx);
  }

  function prevTrack() {
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }
    playIndex(currentIndex - 1);
  }

  function stopPlayback() {
    killCurrent();
    updateUI();
  }

  async function pickTrack(requestedSlot) {
    const { folder, slotSize } = getConfig();
    if (!folder) {
      await pickFolder();
      return;
    }

    if (tracks.length === 0) {
      resetLibrary();
    }

    const activeSlot = currentIndex >= 0 ? Math.floor(currentIndex / slotSize) : 0;
    const maxSlot = Math.max(0, Math.ceil(tracks.length / slotSize) - 1);
    const viewSlot =
      typeof requestedSlot === 'number'
        ? Math.min(maxSlot, Math.max(0, requestedSlot))
        : activeSlot;
    const start = viewSlot * slotSize;
    const end = Math.min(tracks.length, start + slotSize);

    const items = [];
    for (let index = start; index < end; index++) {
      const filePath = tracks[index];
      items.push({
        label:
          index === currentIndex && isPlaying
            ? `$(play) ${trackName(filePath)}`
            : trackName(filePath),
        description:
          index === currentIndex && isPlaying ? (isPaused ? 'Paused' : 'Playing') : undefined,
        action: 'play',
        index,
      });
    }

    if (viewSlot > 0) {
      const prevStart = (viewSlot - 1) * slotSize + 1;
      const prevEnd = viewSlot * slotSize;
      items.push({
        label: `$(arrow-left) Previous slot (${prevStart}–${prevEnd})`,
        action: 'slot',
        slot: viewSlot - 1,
      });
    }

    if (end < tracks.length) {
      const nextEnd = Math.min(tracks.length, end + slotSize);
      items.push({
        label: `$(arrow-right) Next slot (${end + 1}–${nextEnd})`,
        action: 'slot',
        slot: viewSlot + 1,
      });
    } else if (!scanner.isExhausted()) {
      items.push({
        label: `$(arrow-right) Load next ${slotSize} songs…`,
        action: 'loadMore',
        slot: viewSlot + 1,
      });
    }

    if (isPlaying) {
      items.push({
        label: '$(debug-stop) Stop',
        action: 'stop',
      });
    }

    items.push({
      label: '$(refresh) Rescan Folder',
      action: 'rescan',
    });

    items.push({
      label: '$(folder-opened) Set Music Folder…',
      action: 'folder',
    });

    const placeHolder =
      tracks.length > 0
        ? `Slot ${viewSlot + 1} (${start + 1}–${end} of ${tracks.length}${
            scanner.isExhausted() ? '' : '+'
          })`
        : `No audio files found in ${folder}`;

    const choice = await vscode.window.showQuickPick(items, { placeHolder });
    if (!choice) return;

    if (choice.action === 'play') {
      playIndex(choice.index);
    } else if (choice.action === 'slot') {
      await pickTrack(choice.slot);
    } else if (choice.action === 'loadMore') {
      const added = loadNextSlot();
      await pickTrack(added > 0 ? choice.slot : viewSlot);
    } else if (choice.action === 'rescan') {
      killCurrent();
      resetLibrary();
      await pickTrack(0);
    } else if (choice.action === 'stop') {
      stopPlayback();
    } else if (choice.action === 'folder') {
      await pickFolder();
    }
  }

  context.subscriptions.push(
    prevItem,
    playPauseItem,
    nextItem,
    nameItem,
    vscode.commands.registerCommand('statusMusic.playPause', playPause),
    vscode.commands.registerCommand('statusMusic.next', nextTrack),
    vscode.commands.registerCommand('statusMusic.prev', prevTrack),
    vscode.commands.registerCommand('statusMusic.pick', pickTrack),
    vscode.commands.registerCommand('statusMusic.setFolder', pickFolder),
    vscode.commands.registerCommand('statusMusic.stop', stopPlayback),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('statusMusic.folder')) {
        killCurrent();
        resetLibrary();
      } else if (
        e.affectsConfiguration('statusMusic.maxNameLength') ||
        e.affectsConfiguration('statusMusic.slotSize')
      ) {
        updateUI();
      }
    }),
    { dispose: () => {
      stopAnimation();
      killCurrent();
    },
   }
  );

  resetLibrary();
}

function deactivate() {
  // Cleanup is handled by context.subscriptions disposal.
}

module.exports = {
  activate,
  deactivate,
};

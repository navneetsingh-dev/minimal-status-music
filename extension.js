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
  const dirMtimes = new Map();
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
        const dirMtime = getDirMtime(nextDir);
        if (dirMtime !== -1) {
          dirMtimes.set(nextDir, dirMtime);
        }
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

  function hasChanges() {
    for (const [dirPath, prevMtime] of dirMtimes.entries()) {
      const currentMtime = getDirMtime(dirPath);
      if (currentMtime === -1 || currentMtime !== prevMtime) {
        return true;
      }
    }
    return false;
  }

  return {
    loadNextBatch,
    hasChanges,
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
  let currentIndex = -1;
  let currentProc = null;
  let isPlaying = false;
  let isPaused = false;
  let manualStop = false;
  let animTimer = null;
  let animFrame = 0;
  let startedAt = null;
  let offsetSec = 0;
  const STATE_KEY = 'statusMusic.playbackState';

  function getCurrentOffset() {
    if (isPlaying && !isPaused && startedAt !== null) {
      return offsetSec + Math.max(0, (Date.now() - startedAt) / 1000);
    }
    return offsetSec;
  }

  function savePlaybackState(customOffset) {
    const filePath =
      currentIndex >= 0 && currentIndex < tracks.length ? tracks[currentIndex] : null;
    const { folder } = getConfig();
    if (!folder || !filePath || !context.globalState) return;
    const sec = typeof customOffset === 'number' ? customOffset : getCurrentOffset();
    void context.globalState.update(STATE_KEY, {
      folder,
      filePath,
      offsetSec: Math.max(0, sec),
    });
  }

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
      if (scanner.hasChanges()) {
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

  function resetLibrary(restoreSaved) {
    const { folder } = getConfig();
    tracks = [];
    loadedSet = new Set();
    scanner = createTrackScanner(folder);
    startedAt = null;
    offsetSec = 0;
    loadNextSlot();

    if (restoreSaved && context.globalState) {
      const saved = context.globalState.get(STATE_KEY);
      if (saved && saved.folder === folder && saved.filePath && fs.existsSync(saved.filePath)) {
        const existingIdx = tracks.indexOf(saved.filePath);
        if (existingIdx >= 0) {
          currentIndex = existingIdx;
        } else {
          tracks.unshift(saved.filePath);
          loadedSet.add(saved.filePath);
          currentIndex = 0;
        }
        offsetSec = Number.isFinite(saved.offsetSec) ? Math.max(0, saved.offsetSec) : 0;
        isPaused = offsetSec > 0;
        updateUI();
        return;
      }
    }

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

  function playIndex(index, startOffset = 0) {
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }

    const wrapped = ((index % tracks.length) + tracks.length) % tracks.length;
    currentIndex = wrapped;
    const filePath = tracks[currentIndex];
    const { ffplayPath, volume } = getConfig();
    const safeOffset = Math.max(0, Number(startOffset) || 0);

    killCurrent();
    manualStop = false;

    const args = ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', String(volume)];
    if (safeOffset > 0.1) {
      args.push('-ss', safeOffset.toFixed(1));
    }
    args.push(filePath);

    let proc;
    try {
      proc = spawn(ffplayPath, args, { stdio: 'ignore' });
    } catch (err) {
      isPlaying = false;
      isPaused = false;
      startedAt = null;
      updateUI();
      vscode.window.showErrorMessage(`Status Music: failed to start ffplay (${err.message}).`);
      return;
    }

    currentProc = proc;
    isPlaying = true;
    isPaused = false;
    offsetSec = safeOffset;
    startedAt = Date.now();
    savePlaybackState(safeOffset);
    updateUI();

    proc.on('error', (err) => {
      if (proc !== currentProc) return;
      currentProc = null;
      isPlaying = false;
      isPaused = false;
      startedAt = null;
      updateUI();
      vscode.window.showErrorMessage(`Status Music: ffplay error (${err.message}).`);
    });

    proc.on('exit', (code) => {
      if (proc !== currentProc) return;
      currentProc = null;
      isPlaying = false;
      isPaused = false;
      startedAt = null;
      if (!manualStop && code === 0 && tracks.length > 0) {
        offsetSec = 0;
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
    if (isPlaying && !isPaused) {
      offsetSec = getCurrentOffset();
      startedAt = null;
      savePlaybackState(offsetSec);
      killCurrent();
      isPaused = true;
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
    playIndex(currentIndex >= 0 ? currentIndex : 0, offsetSec);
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
    playIndex(nextIdx, 0);
  }

  function prevTrack() {
    if (!ensureTracks()) {
      void pickFolder();
      return;
    }
    playIndex(currentIndex - 1, 0);
  }

  function stopPlayback() {
    offsetSec = 0;
    startedAt = null;
    savePlaybackState(0);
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
    {
      dispose: () => {
        savePlaybackState();
        stopAnimation();
        killCurrent();
      },
    }
  );

  resetLibrary(true);
}

function deactivate() {
  // Cleanup is handled by context.subscriptions disposal.
}

module.exports = {
  activate,
  deactivate,
};

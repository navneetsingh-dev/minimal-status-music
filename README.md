# Minimal Status Music

Minimal, zero-UI VS Code extension that plays local music from the status bar using `ffplay`.

No sidebar, no webview, no npm runtime dependencies — just `<`, play/pause, `>`, and the current track name right next to `Spaces: 4`.

## Features

- **Minimal status bar controls:** Previous, Play/Pause, Next, and the clean track name (no full path or file extension).
- **Subtle playing animation:** Animated equalizer bar next to the song name while playing.
- **Keyboard shortcuts:** Control playback without leaving your editor.
- **Lazy slot-by-slot scanning:** Scans large folders (including subfolders) in slots of 10 songs at a time instead of loading everything at once.
- **Auto-advance & fresh detection:** Plays the next track when one finishes and checks the root folder's `mtime` on wrap-around to pick up newly added songs.
- **Supported formats:** `.mp3`, `.wav`, `.flac`, `.ogg`, `.opus`, `.m4a`, `.aac`, `.wma`, `.webm`.

## Requirements

- **VS Code** `^1.80.0`
- **`ffplay`** (from FFmpeg) installed and available in `PATH`, or configured via `statusMusic.ffplayPath`:
  - **Fedora:** `sudo dnf install ffmpeg` *(or `sudo dnf install ffmpeg-free`)*
  - **Ubuntu / Debian:** `sudo apt install ffmpeg`
  - **macOS:** `brew install ffmpeg`
  - **Windows:** `winget install Gyan.FFmpeg` *(note: pause stops the track on Windows because `SIGSTOP`/`SIGCONT` are not supported)*

## Installation

1. Download `status-music-0.0.4.vsix` (from GitHub Releases or your local build).
2. Drag and drop the `.vsix` onto VS Code's **Extensions** sidebar  
   *(or run `code --install-extension status-music-0.0.4.vsix`).*
3. Reload VS Code if prompted.

## Usage

1. Click **Music** in the bottom-right status bar (or run **Status Music: Set Music Folder**) and select your songs directory.
2. Use `<`, play/pause, `>` — or the shortcuts below — to control playback.
3. Click the song name anytime to browse the current slot of 10 tracks, switch slots, load the next slot, rescan, stop, or change the folder.

### Keyboard Shortcuts

| Action | Linux / Windows | macOS |
| --- | --- | --- |
| Play / Pause | `Ctrl+Alt+P` | `Cmd+Alt+P` |
| Next Track | `Ctrl+Alt+Right` | `Cmd+Alt+Right` |
| Previous Track | `Ctrl+Alt+Left` | `Cmd+Alt+Left` |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `statusMusic.folder` | `""` | Path to your local audio directory (supports `~/`). |
| `statusMusic.ffplayPath` | `"ffplay"` | Path to the `ffplay` executable. |
| `statusMusic.volume` | `100` | Playback volume percentage (`0–100`). |
| `statusMusic.maxNameLength` | `28` | Max song name length shown in the status bar (`8–80`). |
| `statusMusic.slotSize` | `10` | Number of songs scanned per slot (`1–100`). |

## License

MIT — © 2026 [Navneet Singh](https://github.com/navneetsingh-dev)

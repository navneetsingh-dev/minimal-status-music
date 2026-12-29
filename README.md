# Status Music

Minimal VS Code status bar music player powered by `ffplay`. No sidebar, no webview, no dependencies.

Shows `<`, play/pause, `>`, and the current track name right next to `Spaces: 4`. Large music folders are scanned lazily in slots of 10 songs at a time.

## Setup

1. Drag and drop the `.vsix` onto VS Code's **Extensions** sidebar (or run `code --install-extension status-music-0.0.3.vsix`).
2. Click `Music` in the bottom-right status bar (or run **Status Music: Set Music Folder**) and pick your songs directory.
3. Click the song name anytime to browse the current slot of 10 songs, load the next slot, rescan, stop, or change the folder.

## Settings

- `statusMusic.folder` — Path to your local audio directory (supports `~/`).
- `statusMusic.ffplayPath` — Path to `ffplay` (default: `"ffplay"`).
- `statusMusic.volume` — Volume percentage `0–100` (default: `100`).
- `statusMusic.maxNameLength` — Max displayed song name length (default: `28`).
- `statusMusic.slotSize` — Number of songs scanned per slot (default: `10`).

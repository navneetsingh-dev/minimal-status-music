# Changelog

All notable changes to **Status Music** are documented in this file.

## [Unreleased]

### Changed
- Planned: async folder scanning and additional optimizations for very large libraries.

## [0.0.6] - 2026-12-30

### Fixed
- Tracked `mtimeMs` for every visited directory and subfolder using a `Map` inside `createTrackScanner()`, so newly added or removed songs inside subfolders are detected on wrap-around.

### Changed
- Removed the root-only `rootMtime` check in favor of `scanner.hasChanges()`.
- Updated `README.md` with subfolder `mtime` detection and `0.0.6` install instructions.

## [0.0.5] - 2026-12-30

### Fixed
- Tracks no longer lose their position and restart from the beginning on pause/resume or VS Code reload.
- Pause now saves elapsed playback time (`offsetSec`) and cleanly stops `ffplay`; resume seeks directly with `ffplay -ss <seconds>`, fixing suspended PipeWire/PulseAudio streams and adding true mid-song pause/resume on Windows.

### Added
- Persisted the last played folder, track path, and playback offset in `context.globalState` across VS Code reloads without rescanning the full folder.

### Changed
- Next track, previous track, and Stop now reset playback position to `0`.

## [0.0.4] - 2026-12-29

### Added
- Default keyboard shortcuts for Play/Pause (`Ctrl+Alt+P` / `Cmd+Alt+P`), Next Track (`Ctrl+Alt+Right` / `Cmd+Alt+Right`), and Previous Track (`Ctrl+Alt+Left` / `Cmd+Alt+Left`).
- Subtle animated equalizer bar next to the song name while playing (automatically stops on pause, stop, or dispose).
- Author metadata (`Navneet Singh`) and updated publisher ID to `navneetsingh-dev`.

### Changed
- Rewrote `README.md` with features, OS-specific FFmpeg install commands, drag-and-drop installation steps, keyboard shortcuts table, settings table, and MIT license credit.

## [0.0.3] - 2026-12-28

### Added
- Lazy slot-by-slot scanning with `statusMusic.slotSize` (default `10`).
- Paged Quick Pick view with Previous slot, Next slot / Load next songs, and Rescan Folder actions.

### Changed
- Checked root folder `mtime` on wrap-around to detect newly added songs without rescanning unchanged large folders.

## [0.0.2] - 2026-12-28

### Fixed
- Previous/next buttons now rescan the music folder so newly downloaded tracks are picked up.
- Switched track termination to `SIGKILL` so paused `ffplay` processes stop cleanly on track change.

## [0.0.1] - 2026-12-28

### Added
- Initial release with minimal status bar controls (`<`, play/pause, `>`, and song name).
- Headless audio playback via `ffplay` with pause/resume (`SIGSTOP`/`SIGCONT`) on Linux and macOS.
- Configurable music folder, `ffplay` path, volume, and max track name length.

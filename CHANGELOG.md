#Changelog
All notable changes to **Status Music** are documented in this file.

##[Unreleased]

### Added
- Keyboard shortcuts for previous, next and play/pause.
- Small status bar animation while a track is playing.

### Changed
- Async/optimized folder scanning for large libraries and subfolders.

## [0.0.3] - 2026-12-28

### Added
- Lazy slot by slot scanning with 'statusMusic.slotsize' (default '10').
- Paged Quick Pick View with previous slot, Next slot / Load next songs, and Rescan Folder actions.

### Changed
- Automatically check root folder 'mtime' on wrap-around to detect newly added songs without rescanning unchanged folders.

## [0.0.2] - 2026-12-28

### Fixed
- Previous/next buttons now rescan the whole folder so newly downloaded tracks are picked
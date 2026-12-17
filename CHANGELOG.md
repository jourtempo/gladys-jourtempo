# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [1.0.4] - 2026-12-17

### Fixed

- The billed day now changes at the first Gladys poll after 06:00 (Tempo) and 01:00 (EJP), within a
  minute, and stale data turns to "Inconnu" at the first poll after its expiry (plus the duration of
  an API read if one is due at that time, 20 seconds at most). Before, the states were only recomputed at each API read,
  every 15 minutes: the change could come up to 14 minutes late. The API is still read about every
  15 minutes (also during an outage); the states are recomputed every minute from memory. Calls
  that arrive during a read share it (at start-up, no more "Inconnu" for a minute).
- A clock set back no longer pauses the API reads.

## [1.0.3] - 2026-12-13

### Changed

- Declared for France only (`countries: ["FR"]`): the Gladys catalog of an
  instance located elsewhere no longer lists it in its browse views (the
  search still finds it). Requires Gladys 5.3.0 or later.

## [1.0.2] - 2026-12-13

### Fixed

- Tempo day now runs from 06:00 to 06:00 (Paris time), as billed. Between midnight and 06:00 the
  sensors showed the colour of the next day.
- EJP day now ends at 01:00, with the peak period, instead of midnight.

## [1.0.1] - 2026-11-18

### Added

- EJP device: EJP day today and tomorrow (0/1 and readable state), EJP days left.
- PP device: PP peak day today and tomorrow (0/1 and readable state), PP days left.
- Optional Tempo device: red/white day alerts, colour today and tomorrow, days left.
- Stale data (past the API `perime_apres` date): binary sensors at 0, texts at "Inconnu".

[Unreleased]: https://github.com/jourtempo/gladys-jourtempo/compare/v1.0.4...HEAD
[1.0.4]: https://github.com/jourtempo/gladys-jourtempo/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/jourtempo/gladys-jourtempo/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/jourtempo/gladys-jourtempo/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/jourtempo/gladys-jourtempo/releases/tag/v1.0.1

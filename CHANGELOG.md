# Changelog

All notable changes to this project are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.3] - 2026-12-30

### Changed

- Widened `engines.dsh` from `^0.3.0-rc.4` to
  `^0.3.0-rc.4 || ^0.4.0-rc.2`, so the plugin installs and activates on
  DeepSeek Harness `0.4.0-rc.2` while older `0.3.x` installations stay
  supported.
- Runtime code is unchanged. The Host's route registration with
  `auth: 'required'`, the bundled `@deepseek-ai/schemastery` peer, and the
  sidebar footer action slot were re-checked against `0.4.0-rc.2`.

## [1.1.2] - 2026-12-20

### Fixed

- The restart button no longer makes the window vanish into the tray, look
  finished, and then restart only after a twelve-second pause. The DSH desktop
  shell handles the helper's graceful `taskkill` (WM_CLOSE) by hiding its
  window to the tray instead of quitting, while the process and its port stay
  alive. On Windows the helper now force-ends the desktop application by pid
  immediately; the old instance is gone before the replacement starts. POSIX
  keeps its graceful-first path.

## [1.1.1] - 2026-12-20

### Fixed

- Adapted the Host half to DeepSeek Harness `0.3.0-rc.4`. It no longer calls the
  removed `connection.requestRejection` API, which threw before the restart
  helper could be spawned, so the button stayed on "Restarting" for the whole
  180 second polling window and never restarted anything.
- The `/__local-restart` route now declares the framework's `auth: 'required'`
  route policy; the `connection` service dependency is gone. The composition's
  `webserver/authorize` stage still enforces the Host/Origin fence and the
  browser session before the handler runs.
- The button now shows "Restart failed" immediately when the restart request
  answers with a non-2xx status, instead of polling as if the restart had
  started. A dropped connection is still treated as a restart in progress.

### Changed

- Added `engines.dsh: "^0.3.0-rc.4"` so incompatible Harness versions refuse
  the plugin at install or activation time.
- Tests, README, README_CN, SECURITY and CONTRIBUTING describe the route-level
  auth model; both `/ping` and `/restart` require the application session.

## [1.1.0] - 2026-12-02

### Changed

- Renamed the package and repository to `dsh-one-click-restart`. The old name
  read the same as a dozen other restart plugins in the catalogue; the new one
  says what the button does and where it lives. Installations keep working but
  must be re-added once, because the package identity changed.
- The README and the catalogue description now lead with the case the plugin
  exists for: installing, updating or removing a plugin needs a restart before
  it takes effect.


### Added

- `Stable release asset` workflow: every published release gets a copy of its
  tarball under the version-free name `dsh-one-click-restart.tgz`, so the catalogue
  entry's `releases/latest/download/` URL keeps resolving without a new submission.

## [1.0.2] - 2026-12-01

### Changed

- New application icon: a circular restart arrow whose lower-right stroke grows
  into a whale tail, so the two ideas read as one continuous form. The 24 px
  vector and the 180 px storefront raster come from the same traced path.
- The glyph is nudged to its optical centre (the ink centroid sits on the tile's
  vertical axis) instead of the raw bounding-box centre.
- No runtime code changed; this release ships the icon, `icon.svg` and the
  documentation that references the artefact name.

## [1.0.1] - 2026-11-30

### Changed

- `@deepseek-ai/schemastery` is now declared in `peerDependencies` rather than
  `dependencies`, following the plugin catalog's guidance that official
  `@deepseek-ai/*` packages be supplied by the Harness installation. The plugin
  still bundles no third-party code.
- The import allow-list test now accepts a declared peer dependency, and the
  README, README_CN, SECURITY and CONTRIBUTING notes describe the peer
  relationship.
- Install links and the tarball filename in the documentation point at 1.0.1.

## [1.0.0] - 2026-11-30

First release as a standalone repository. The plugin was previously developed as
a local package linked into one profile.

### Added

- Sidebar footer action that restarts the running DeepSeek Harness process and
  reloads the page once the replacement instance answers.
- `GET /__local-restart/ping` liveness probe and `POST /__local-restart/restart`
  restart endpoint, both behind the composition's connection fence.
- Detached restart helper that waits for the old listener to release the port
  before starting the replacement, so the restart does not end in `EADDRINUSE`.
- Desktop and CLI launch modes: the desktop application is relaunched through its
  own executable, while a `dsh web` invocation replays its original command line,
  arguments and working directory.
- `enabled` config toggle, also exposed as a switch on the plugin settings page.
- Simplified Chinese and English locale dictionaries for the settings card and
  the sidebar action.
- `scripts/verify-package.mjs`, a prepack gate for manifest, shipped files, patch
  target, locale completeness and accidental secrets or home paths.
- Node test suite covering manifest and exports, patch composition target, locale
  key parity, import allow-list, the connection-fence assertions in the Host half,
  the packaging gate, the single-flight guard, exclusive log-file creation and the
  bounded body drain.
- Single-flight restart guard: a click while a restart is already running is
  refused with `409` instead of spawning a second helper.
- The restart route answers an unauthorized caller before reading its body and
  closes that connection, so an unfinished request cannot hold a socket.
- Restart log files are created exclusively; a name collision in a shared
  temporary directory gets a suffix instead of reusing a pre-existing file.
- A helper process that cannot be started — including an install where
  `restart-helper.mjs` is missing — is answered with `500` and the running
  application is left untouched (previously the route answered `202` and quit).
- The Windows helper resolves `taskkill` from the system directory instead of
  `PATH`, and records unreadable replacement arguments in the log.
- Bilingual README, MIT license, security policy, contribution guide, CI
  workflow and dependency-free tests.

### Known Limitations

- Windows is the only platform exercised end to end. The POSIX branches of the
  helper (window activation, process listing) are implemented but untested.
- No confirmation step: one click restarts immediately.
- `dsh tui` launches are not given their own restart path; the helper replays the
  command line it was given.

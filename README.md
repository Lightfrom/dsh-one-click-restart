# Restart Button for DeepSeek Harness

[![CI](https://github.com/Lightfrom/dsh-one-click-restart/actions/workflows/ci.yml/badge.svg)](https://github.com/Lightfrom/dsh-one-click-restart/actions/workflows/ci.yml)

A `Restart` button in the sidebar foot, next to **Settings**. Installing,
updating or removing a plugin normally needs a restart before it takes effect;
one click quits DeepSeek Harness and starts it again, and the page reloads by
itself once the new instance answers.

[中文文档](README_CN.md)

## Overview

DeepSeek Harness has no built-in way to restart itself from the interface, and
that is exactly what plugin work keeps asking for: a freshly installed, updated
or removed bundle only takes effect once the host has restarted. Closing the
window and opening the application again is the only built-in route. This plugin
puts that whole sequence behind one button and keeps the browser page in the
loop, so a restart feels like a page reload instead of a lost session.

The plugin is a normal DSH bundle. It can be switched off from
**Settings → Plugins** at any time, and turning it off removes the button, its
route and its styles without a restart.

## Key Features

- **One click, no confirmation.** The button starts the restart immediately.
- **The page survives.** It shows `Restarting`, waits for the replacement, then
  reloads onto the new instance.
- **Correct on both launch modes.** The desktop application is relaunched as the
  application (not as a second headless Host), and a plain `dsh web` launch
  replays its own command line. Either way the old listener is gone before the
  replacement binds, so the restart does not end in `EADDRINUSE`.
- **Guarded endpoint.** Both `/__local-restart` routes declare the framework's
  `auth: 'required'` policy, so the composition's own `connection` service
  enforces the Host/Origin fence and the browser session before the plugin's
  handler runs. Another local process cannot probe or restart your Harness.
- **Live switch.** `enabled` is the only setting; toggling it disposes or mounts
  the plugin row without restarting.
- **Bilingual.** The button, the plugin card and the dictionaries ship in
  Simplified Chinese and English.

## Screenshot

The restart action sits at the bottom of the sidebar, below the workspace list
and above the account row:

![The Restart button at the bottom of the DeepSeek Harness sidebar](assets/restart-button-sidebar-en.png)

## Architecture

Three parts, split by what each one is allowed to do:

```
 Browser page                Host process                 Detached helper
 ────────────                ────────────                 ─────────────────
 click
   │ POST /__local-restart/restart
   ├────────────────────────▶ fence check
   │                          spawn helper ─────────────▶ waits for the port
   │ 202 Accepted                                          to be released
   │                          exit                          │
   │ poll GET /__local-restart/ping                        │ close the app
   │                          (gone)                        │ start it again
   │                                                        ▼
   └──────────── reload ◀──────────── new instance listens ─┘
```

- `index.js` (Host) registers the route and starts the helper with the
  invocation the replacement must use.
- `restart-helper.mjs` is detached with `stdio: 'ignore'`, so it outlives the
  process it replaces. It closes the application, waits for the port, starts the
  replacement and logs every step.
- `client.js` (Client) registers the sidebar button and runs the
  wait-then-reload loop.
- `restart-utils.mjs` holds the dependency-free pieces the Host half uses: the
  single-flight guard (`409` while a restart is running), exclusive creation of
  the log file, and a capped body drain for authorized requests.

## Project Structure

```
dsh-one-click-restart/
├── .github/workflows/ci.yml   Syntax, packaging gate and tests on push
├── assets/
│   ├── icon-180.png           Raster storefront icon (PNG)
│   ├── restart-button-sidebar-en.png  Screenshot used by this README
│   └── restart-button-sidebar.png     Same view in Chinese
├── client.js                  Client half: the sidebar button and reload loop
├── cordis.patch.yml           Bundle patch that inserts the plugin row
├── docs/verification.md       Checks run for the 1.0.x releases and their results
├── icon.svg                   Plugin card icon
├── index.js                   Host half: guarded endpoint and helper spawn
├── locale/
│   ├── en.json                Plugin card title and description (English)
│   └── zh.json                Plugin card title and description (Chinese)
├── package.json               Manifest: exports, dsh.bundle, dsh.client
├── restart-helper.mjs         Detached helper that performs the restart
├── restart-utils.mjs          Guard, exclusive log file and bounded body drain
├── scripts/verify-package.mjs Packaging gate used by `prepack`
├── test/plugin.test.mjs       Structure, i18n, dependency and secret tests
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md                  This file
├── README_CN.md               Chinese README
└── SECURITY.md
```

## Requirements

- DeepSeek Harness Desktop, or a standalone `dsh` CLI. Development and the live
  check were done on Windows; the POSIX branches in the helper are present but
  have not been exercised. The packaged `dsh.cmd` shim exports
  `ELECTRON_RUN_AS_NODE=1`, so a launch through it is classified as the desktop
  Host; its restart reopens the desktop application instead of replaying that
  CLI invocation.
- Node.js 20 or newer for development and for the test suite. The plugin itself
  runs inside Harness and only uses `node:` builtins plus
  `@deepseek-ai/schemastery`, which Harness already provides; it is declared as a
  peer dependency instead of being bundled.

## Installation

The plugin is not published to npm, so install it from the artifact or the
repository. Every method below ends with a restart of Harness: bundle patches are
composed at launch.

**From the packaged tarball** (recommended; `pnpm add` accepts a local file).
Download it from the [v1.1.1 release](https://github.com/Lightfrom/dsh-one-click-restart/releases/tag/v1.1.1)
(the release also carries `SHA256SUMS.txt` and a source zip):

```bash
dsh plugin --profile desktop add ./dsh-one-click-restart-1.1.1.tgz
```

**From a clone of this repository:**

```bash
git clone https://github.com/Lightfrom/dsh-one-click-restart.git
dsh plugin --profile desktop add ./dsh-one-click-restart
```

**From npm, once it is published:**

```bash
dsh plugin --profile desktop add dsh-one-click-restart
```

Replace `desktop` with the profile you actually run (`dsh --profile <name>`).

Then quit and relaunch Harness. The button appears in the sidebar footer, beside
**Settings**. If an earlier development build of this plugin is still installed
under another package name, remove it first so only one restart button is
registered.

To uninstall:

```bash
dsh plugin --profile desktop remove dsh-one-click-restart
```

## Configuration

The row has one option:

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Register the button and the restart route. `false` leaves nothing behind. |

**Settings → Plugins → Restart Button** toggles the same option, live. A patch
file can also set it:

```yaml
- id: dsh-one-click-restart
  config:
    enabled: false
```

## Quick Start

1. Install the bundle (see above) and relaunch Harness.
2. Find **Restart** (中文界面: **重启**) at the bottom of the sidebar.
3. Click it. The label changes to **Restarting**, the window closes, and the
   page reloads when the new instance is listening.

The restart takes several seconds: the application has to finish quitting before
the replacement starts. The helper log records how long each step took.

## Usage

- **Restarting the desktop application** is the primary use case: the helper
  closes the application through its own close path, waits for the Host port to
  be released, then starts the application executable again with a normal window.
- **Restarting `dsh web` from a terminal** replays the original command line and
  working directory. The terminal that started it can be left alone.
- **Turning the feature off** before a demo: **Settings → Plugins → Restart
  Button → off**.

## API Reference

Two routes, both under `/__local-restart`. They are internal to the page and are
not a public API.

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/__local-restart/ping` | `200 {"ok":true,"port":51885}` while the instance is alive and the caller is authorized |
| `POST` | `/__local-restart/restart` | `202` with `{ok, port, helperPid, log}` when the restart was scheduled |
| `POST` | `/__local-restart/restart` | `401` when the caller has no session credential; `409` while a restart is already in flight; `405` for a non-POST method |
| any | other paths under the prefix | `404` |

Both routes are registered with `auth: 'required'`. The composition's
`connection` service answers on the `webserver/authorize` stage (Host/Origin
fence plus the browser session) before this plugin's handler is entered, so the
plugin no longer calls the connection service itself. The reply is sent before
the process exits, which is why the page treats a hung fetch as success and then
polls `/ping`. A response that arrives with a non-2xx status means the Host
refused or could not schedule the restart; the button shows **Restart failed**
immediately instead of waiting out the polling window.

## Examples

Both routes require the application's session. A bare `curl` carries no
credential and is refused (expected, not a bug):

```bash
curl -i http://127.0.0.1:51885/__local-restart/ping
# HTTP/1.1 401 Unauthorized

curl -i -X POST http://127.0.0.1:51885/__local-restart/restart
# HTTP/1.1 401 Unauthorized
```

Switch the row off from the profile's patch file, then relaunch:

```bash
# ~/.dsh/profiles/desktop/cordis.patch.yml
- id: dsh-one-click-restart
  config:
    enabled: false
```

## Testing

The suite uses only `node:` builtins, so no install step is needed:

```bash
node --test                 # 13 structure/contract/helper-behaviour tests
node scripts/verify-package.mjs   # packaging gate (also runs in prepack)
node --check index.js client.js restart-helper.mjs restart-utils.mjs
```

`scripts/verify-package.mjs` is the gate `npm pack` / `pnpm pack` runs: it fails
on a missing published file, a patch that names another package, an incomplete
locale catalog, or credential/home-path material in a shipped file.

The tests do not start Harness. What was verified against a running instance,
and what was not, is recorded in [docs/verification.md](docs/verification.md).

## Releasing

1. Bump `version`, update CHANGELOG, run the checks in [Testing](#testing), then `npm pack`.
2. Create a GitHub Release and upload the tarball as `dsh-one-click-restart-<version>.tgz`
   (the source zip and `SHA256SUMS.txt` are optional extras).
3. The [Stable release asset](.github/workflows/stable-asset.yml) workflow copies that
   tarball to `dsh-one-click-restart.tgz`, which is the URL the plugin catalogue installs from,
   so `releases/latest/download/dsh-one-click-restart.tgz` always serves the newest release.

## Troubleshooting

**The button does not appear.** Confirm the bundle is installed
(`dsh plugin --profile desktop list`), that the row is not disabled on the
Plugins page, and that the sidebar is in its expanded state; the button is
placed in `sidebar.footer.action`.

**The click works but Harness does not come back.** Every step is appended to
`%TEMP%\dsh-restart-<timestamp>.log` (`$TMPDIR` on macOS/Linux). The log says
which step stopped: closing the application, waiting for the port, or starting
the replacement.

**The replacement exits with `EADDRINUSE`.** Another Harness instance still
holds the port. Quit the old instance, then click again.

**The page stays on `Restarting`.** The replacement did not answer within the
3-minute window; the label turns into **Restart failed**. Start Harness
manually and read the helper log.

**On Linux under Wayland the window may take longer to reappear.** The helper
starts the executable detached and does not wait for a window; the page reload
is the signal that the backend is up.

## Roadmap

- Optional confirmation step (config flag), for users who click by accident.
- A keyboard shortcut for the same action.
- Cover the plain `dsh tui` launch mode explicitly.

These are planned, not implemented. Nothing above is available in 1.0.x.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
first: it lists the checks a change must pass and the one rule this plugin never
breaks (the endpoint stays behind the framework's required-auth fence).

## Security

The endpoint is restricted to the page that owns this application, and the
helper only replays a local invocation. The trust model, the log-file contents
and the reporting process are in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Lightfrom.

## Acknowledgements

Built as a plugin for DeepSeek Harness. The sidebar layout, theme tokens and
slot API come from the Harness client.

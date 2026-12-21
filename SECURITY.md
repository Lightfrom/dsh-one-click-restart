# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| 1.x | Yes |
| < 1.0 | No (development builds) |

## Reporting a Vulnerability

Do not open a public issue for a vulnerability. Once this repository is hosted on
GitHub, use **Security → Advisories → Report a vulnerability** (a private
advisory). Include the version, the platform, and the smallest reproduction you
have. Please do not include real credentials, session cookies or personal data in
the report.

There is no security contact address for this project yet; the private advisory
is the only channel.

## What This Plugin Does With Privileges

The plugin runs with the privileges of the Harness process, which is the
logged-in user. It does not ask for elevation.

- **Routes.** Both `GET /__local-restart/ping` and `POST /__local-restart/restart`
  declare the framework's `auth: 'required'` route policy. The composition's
  authorization stage (the `connection` service on `webserver/authorize`) checks
  the Host/Origin fence and the browser session before the plugin's handler
  runs, so a request without this launch's credential is refused before any
  body is read. An authorized `ping` reveals only the listening port. A second
  restart while one is already running gets `409`, and only an authorized
  request has its body drained, with a 2 second cap.
- **Process control.** `restart-helper.mjs` closes the application it was
  started from and starts the executable the Host handed it. Both values come
  from the Host's own `process.execPath` / `process.ppid`, never from the HTTP
  request, so a caller cannot choose what runs. A helper that fails to spawn is
  reported as `500` and the application keeps running instead of closing with
  nothing left to relaunch it. On Windows `taskkill` is resolved from the system
  directory rather than `PATH`.
- **Log file.** The Host creates the log file exclusively (`wx`) and the helper
  appends to the file it was handed; a name collision adds a suffix instead of
  reusing a pre-existing file, which closes the symlink-precreation window on a
  shared temporary directory. Path: `%TEMP%\dsh-restart-<timestamp>.log`
  (`$TMPDIR` on POSIX). It records pids, the executable path, the argument list,
  port probes and step timings. It contains no session credential, no request
  body and no user content. On a multi-user machine another local user may be
  able to read the file; it is diagnostics, not a secret store.

## Trust Model and Known Limits

- The restart route is reachable only from this application's page in a normal
  installation. A local process that has stolen the session credential could
  also call it, but that credential already grants the whole Harness API, so the
  route grants no additional capability.
- The helper ends the desktop application by pid: directly with `taskkill /F`
  on Windows, where the DSH shell turns a close request into hide-to-tray, and
  after a graceful close request times out on POSIX. Pid reuse between reading
  the pid from the Host and the kill is a theoretical race; the window is
  seconds and the app is already quitting.
- On Windows a `.cmd`/`.bat` launcher is replayed through `shell: true`. The
  arguments are the Host's own argv, not remote input.
- Restarting is disruptive by design: unsaved work in the page is lost, exactly
  as if the window had been closed.

## Dependency Policy

The plugin declares one peer dependency, `@deepseek-ai/schemastery`, the schema
library Harness itself uses for plugin config. It is supplied by the Harness
installation rather than bundled, and the package is published by the Harness
project. `npm audit` results are reviewed when the peer range changes.

## What Is Not Collected

No telemetry, no analytics, no network requests. The plugin talks only to the
Harness process it runs in.

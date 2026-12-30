# Verification Record

What was actually executed for the releases listed below, on what machine, and
what was not executed. Commands are listed so they can be re-run.

## 1.1.3

1.1.3 adapts the plugin to DeepSeek Harness 0.4.0-rc.2. 1.1.2 declared
`engines.dsh: "^0.3.0-rc.4"`, which does not accept 0.4.0-rc.2, so the Harness
refused the plugin at install or activation time. The package is now 1.1.3 with
`engines.dsh: "^0.3.0-rc.4 || ^0.4.0-rc.2"`. No runtime file changed: against
the running 0.4.0-rc.2 Host the `webServer.registerHttpRoute` contract still
takes `{ method, path, auth: 'required', handler }`, the bundled
`@deepseek-ai/schemastery` is 3.21.0 (peer range `^3.18.4`), and the client
still exposes the `sidebar.footer.action` slot with its `wide` owner prop.

Environment: 2026-12-30, Windows x64, Node.js v24.19.0, DeepSeek Harness
0.4.0-rc.2, pnpm 11.28.5.

Re-run for 1.1.3: `npm run lint`, `npm run verify`, `npm test` (14 pass, 0 fail,
0.29 s), `npm pack` (`dsh-one-click-restart-1.1.3.tgz`, 16 files, 36.5 kB
packed). The tarball was then installed into the desktop profile through the
plugin manager's `install_bundle`: pnpm replaced 1.1.2 with 1.1.3
(`application: applied`, `version: "1.1.3"`, no warnings), the installed
manifest declares the `engines.dsh` range above, the bundle is enabled with no
error, and unauthenticated `GET http://127.0.0.1:63509/__local-restart/ping`
answered `401` (the route is registered and guarded by the framework).

Clicking the sidebar button in the running desktop application was **not
executed by the agent for 1.1.3**: it would terminate the session producing this
record. A real click after the restart is the remaining manual check.

## 1.1.2

1.1.2 removes the twelve-second "hide to tray, then really restart" pause on
Windows desktop. The 1.1.1 helper asked the application to close with
`taskkill /PID <app>` (no `/F`) and waited 12 s for it to exit. The DSH desktop
shell's window close handler prevents the default action and hides the window to
the tray instead of quitting (`app.asar/lib/main.js`), so the old process and
its port stayed alive while the window disappeared; the helper then force-ended
the application at 12 s and only then started the replacement. That is why the
restart looked finished while the tray still restored the old instance. On
win32 the helper now ends the desktop application immediately with
`taskkill /F /PID <app>`; POSIX keeps its graceful-first path.

The desktop run on 1.1.1 recorded the fault in
`%TEMP%\dsh-restart-2026-12-20T12-06-12.log`: `taskkill (pid 11992)` exited 0 at
12:06:13.344 without the process exiting, `application 11992 did not close on
request` at 12:06:25.454, and `replacement started` only at 12:06:26.875. The
window's close handler was read in the installed shell's `lib/main.js`; it calls
`event.preventDefault()` and `window.hide()` while the shell is not quitting.

Environment: 2026-12-20, Windows x64, Node.js v24.19.0, DeepSeek Harness
0.3.0-rc.4, pnpm 11.28.5.

Re-run for 1.1.2: `npm run lint`, `npm run verify`, `npm test` (14 pass, 0 fail,
0.31 s), `npm pack` (`dsh-one-click-restart-1.1.2.tgz`, 16 files, 35.4 kB
packed). The new Windows branch is covered by a source-level regression test
that requires the immediate forced end and keeps the POSIX graceful path.

Clicking the sidebar button in the running desktop application was **not
executed by the agent for 1.1.2**: it would terminate the session producing
this record. Installing `dsh-one-click-restart-1.1.2.tgz` into the desktop
profile and clicking the button once is the remaining manual check.

## 1.1.1

1.1.1 adapts the Host half to DeepSeek Harness 0.3.0-rc.4. The 1.1.0 code called
`ctx.connection.requestRejection`, which no longer exists: the restart POST
threw before the helper was spawned, the page polled for its full 180 seconds
and then reported failure. This release removes that call, relies on the
route-level `auth: 'required'` policy that the framework evaluates on
`webserver/authorize`, and makes the Client show failure as soon as the Host
answers with a non-2xx status. It also declares `engines.dsh: "^0.3.0-rc.4"` and
adds the two matching tests.

Environment: 2026-12-20, Windows x64, Node.js v24.19.0, DeepSeek Harness
0.3.0-rc.4, pnpm 11.28.5.

Re-run for 1.1.1: `npm run lint`, `npm run verify`, `npm test` (13 pass, 0 fail,
0.35 s), `npm pack` (`dsh-one-click-restart-1.1.1.tgz`, 16 files, 33.9 kB
packed), then a clean install into a fresh profile made from the shipped `web`
template in an isolated `DSH_HOME`:
`dsh plugin --profile verify add ./dsh-one-click-restart-1.1.1.tgz` (pnpm adds
`dsh-one-click-restart` to the profile's bundles). The instance booted on a
fixed loopback port with no errors in stdout or stderr. Results:

| Check | Result |
| --- | --- |
| `GET /__local-restart/ping` without a session | `401 unauthorized` |
| `POST /__local-restart/restart` without a session | `401 unauthorized` — both routes are registered and refused by the framework before the plugin handler runs, not `404` and not a thrown handler |
| `GET /?token=…` with the boot token | `200`, sets the session cookie |
| Authenticated `GET /__local-restart/ping` | `200 {"ok":true,"port":56979}` |
| Authenticated ping with `Origin: http://evil.example` | `403 forbidden` — the framework fence is still enforced |
| Authenticated `POST /__local-restart/restart` | `202 {"ok":true,"port":51110,"helperPid":11772,"log":"…"}` |
| Helper log for that request | helper up (pid 11772) replacing port 51110, old tree ended, old listener stopped |
| Replacement after that `202` | **not counted as verification**: the isolated instance inherited `ELECTRON_RUN_AS_NODE=1` from the agent harness, so the plugin took its desktop branch and started the already-running desktop application with no arguments; that second instance exited at once under the single-instance lock |
| Clicking the sidebar button in the running desktop application | **not executed for 1.1.1**; it would close the session that produced this record, and the 1.0.0 end-to-end click below was not repeated |

So the boot, route registration, framework authentication, session pass, the
`202`, the helper spawn and the old-listener teardown were exercised against
0.3.0-rc.4. The restart mechanics (`restart-helper.mjs`, the invocation passed to
it) are unchanged from 1.1.0. What remains unobserved for 1.1.1 is the desktop
branch's full replacement and the page reload in a real browser; the Client's
new `!response.ok` branch is covered by a source-level test, not by a browser
run.

## 1.1.0

1.1.0 renames the package to `dsh-one-click-restart` (repository renamed in the
same move, GitHub redirects the old URL). No runtime behaviour changed: the
button, the two routes, the helper and the configuration are the same code.
Re-run for 1.1.0: syntax checks, the packaging gate, the twelve tests, a clean
tarball install into a fresh profile, and a boot with `/ping` answering on the
new port.

## 1.0.2

1.0.2 changes only the icon: `icon.svg`, `assets/icon-180.png`, plus the version
referenced in the install instructions. No runtime file changed, so the
process-control, fence and restart checks recorded under 1.0.0 still describe the
shipped code. Re-run for 1.0.2: syntax checks, the packaging gate, the twelve
tests, `npm pack`, and a clean install of the new tarball into a fresh profile
followed by a boot and `GET /__local-restart/ping`.

## 1.0.1

1.0.1 changes only the manifest declaration (`@deepseek-ai/schemastery` moved from
`dependencies` to `peerDependencies`) plus the matching documentation and test
allow-list. The gates below were re-run for 1.0.1: syntax checks, the packaging
gate, the twelve-test suite, a clean install from the tarball into a fresh
profile, and a boot with `GET /__local-restart/ping` answering on the new port.
The process-control and fence checks recorded under 1.0.0 were not repeated
because the restarted code is byte-identical.

## Environment

| Item | Value |
| --- | --- |
| Date | 2026-11-30 |
| OS | Windows (x64) |
| Node.js (development) | v24.19.0 |
| DeepSeek Harness | 0.2.2-rc.5, desktop build |
| Shell | MSYS bash / PowerShell |
| Package manager | pnpm 11.28.5 (invoked by `dsh plugin`) |

## Executed Checks

| Check | Command | Result |
| --- | --- | --- |
| Syntax, Host half | `node --check index.js` | pass |
| Syntax, Client half | `node --check client.js` | pass |
| Syntax, helper | `node --check restart-helper.mjs` | pass |
| Syntax, utils | `node --check restart-utils.mjs` | pass |
| Packaging gate | `node scripts/verify-package.mjs` | pass |
| Test suite | `node --test` | 12 pass, 0 fail, 0.3 s |
| Tarball build | `npm pack` | `dsh-one-click-restart-1.0.0.tgz`, 16 files, 28.1 kB packed |
| Clean install into a new profile | `dsh plugin --profile hardtest add ./dist/dsh-one-click-restart-1.0.0.tgz` | installed from the tarball, dependency tree resolved |
| Composition | `dsh --profile hardtest --dump-config` | contains `- id: dsh-one-click-restart` / `name: dsh-one-click-restart` |
| Boot from clean install | `dsh --profile hardtest --port 52021` | listening on `http://127.0.0.1:52021/` |
| Liveness probe, clean install | `curl .../__local-restart/ping` | `200 {"ok":true,"port":52021}` |
| Restart endpoint without a page session | `curl -X POST .../__local-restart/restart` | `401 {"error":"restart requires the session that owns this application"}` |
| Unauthorized POST with an unfinished request body | raw socket: headers with `content-length: 5000`, then no body | `401` after 8 ms — the fence answers before the body, the caller is not held to the request timeout |
| Authenticated restart, first request | `curl -b jar -X POST .../restart` | `202 {"ok":true,"port":52021,"helperPid":…,"log":"…"}` |
| Second authenticated restart while the first is in flight | same POST 50 ms later | `409 {"error":"a restart is already in progress"}` — no second helper spawned |
| Missing helper file (incomplete install) | rename installed `restart-helper.mjs`, then authenticated POST | `500 {"error":"the restart helper did not start; nothing was restarted"}`; a follow-up ping still returned `200`, so the application stayed up |
| Restore after that failure | rename the helper back, click again | `202` again — the single-flight guard released |
| Helper log | `%TEMP%/dsh-restart-2026-11-30T07-55-11.log` | records helper pid, the invocation, the close request, the forced kill of the old tree, the port release and the start of the replacement |
| Upgrade of the live desktop profile | `dsh plugin --profile desktop remove @local/restart-button`, then `add ./dist/dsh-one-click-restart-1.0.0.tgz` | `package.json` and `pnpm-lock.yaml` now list `dsh-one-click-restart`; the old link is gone from `dsh.profile.bundles` |
| Desktop restart, end to end | clicked the sidebar button in the running desktop application | the application quit and came back; the hardened build answered `GET /__local-restart/ping` → `200 {"ok":true,"port":50407}` and unauthenticated `POST /__local-restart/restart` → `401` |

The clean install used a profile created from the shipped `web` template, then the
tarball added to it — no link to this working tree, so it exercises exactly what a
download would install. The test profile and its staging directory were removed
afterwards; the live desktop profile was never modified.

## The Replacement Itself

The `202` → replacement → page reload cycle was observed on the desktop branch:
the sidebar button was clicked in the live application, the process tree was
closed, the replacement started on the same port, and the application came back
(the post-restart probe is in the table above).

The click that triggered it was made with the previous build of the plugin —
the restart mechanics were unchanged by this hardening pass, so it exercises the
same helper path, but the hardened Host half was only confirmed after the
application came back.

The CLI-replay branch (a standalone `dsh` CLI launched without the
`ELECTRON_RUN_AS_NODE` marker) was not exercised here. The packaged `dsh.cmd`
shim exports that marker on every launch, and the plugin reads it as “desktop
Host”, so a CLI instance created through the shim would be restarted by opening
the desktop application instead. The branch is implemented and covered by the
helper unit tests, but not run against a real standalone CLI.

## Not Executed, and Why

| Check | Status | Reason |
| --- | --- | --- |
| Clicking the button and watching the application come back | Observed on the desktop branch | See “The Replacement Itself” above. |
| Visual check of the sidebar button in a browser | Not executed | The served boot manifest proves the client half is composed; no automated browser is available here. |
| Standalone CLI restart (`ELECTRON_RUN_AS_NODE` unset) | Not executed | The packaged `dsh.cmd` always sets the marker, so a plain CLI instance cannot be created on this installation. |
| macOS / Linux restart | Not executed | No machine available. Helper branches are implemented but untested, and the README says so. |
| `dsh tui` launch restart | Not executed | No dedicated path; the CLI replay branch is what would run. |
| Type checking | Not applicable | Plain ESM JavaScript, no TypeScript in the package. |
| Additional linting | Not applicable | No linter configured; `node --check` is the static gate. |
| `npm audit` | Not applicable | One dependency, already a Harness package; no lockfile or range change was made. |

## Reproducing the Checks

```bash
node --check index.js client.js restart-helper.mjs restart-utils.mjs
node scripts/verify-package.mjs
node --test
npm pack --pack-destination dist
dsh plugin --profile <fresh-profile> add ./dist/dsh-one-click-restart-1.0.0.tgz
dsh --profile <fresh-profile> --dump-config | grep -A2 dsh-one-click-restart
```

Create `<fresh-profile>` from a shipped template so it has a web server, for
example `dsh --profile <fresh-profile> --from-default-profile web --dump-config`.

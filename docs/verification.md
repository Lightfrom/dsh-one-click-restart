# Verification Record

What was actually executed for the 1.0.x releases, on what machine, and what was
not executed. Commands are listed so they can be re-run.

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

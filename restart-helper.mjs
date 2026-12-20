/**
 * Detached restart helper for the "重启" sidebar button.
 *
 * It is spawned by the Harness Host process with `detached: true` and
 * `stdio: 'ignore'`, so it survives the very process it is about to replace.
 * It stops the old application by pid and never by tree, because it is itself
 * a descendant of that tree:
 *
 *   1. end the desktop application: forced by pid on Windows, where the DSH
 *      shell hides its window on a close request instead of quitting, and
 *      graceful first on POSIX,
 *   2. wait until the old listener no longer owns the port,
 *   3. wait until the old application is gone, ending it if it lingers,
 *   4. start the invocation the Host handed over,
 *   5. confirm the replacement is alive and write the outcome to the log.
 *
 * Ending the desktop application (not only its Host) is what keeps it
 * restorable: a replacement that is the Host invocation instead of the
 * application holds the port with no window, and every later launch then dies
 * on EADDRINUSE.
 *
 * Every step appends a line to the log file, because the process that would
 * otherwise report a failure is the one being replaced: an invisible restart
 * has to leave evidence behind.
 *
 * Contract (all values come from the Host, which owns the facts):
 *   argv[2] parentPid - the process tree being replaced (the Host's parent, i.e. the app)
 *   argv[3] port      - the port the replacement must take over (0 = unknown)
 *   argv[4] file      - executable re-launching the application
 *   argv[5] argsJson  - JSON array of arguments for that executable
 *   argv[6] cwd       - working directory for the replacement
 *   argv[7] viaShell  - 'true' when the executable is a Windows .cmd/.bat shim
 *   argv[8] logPath   - file every step is appended to
 *   argv[9] nodeMode  - 'false' when the replacement is the application itself
 *                       instead of a Node entry point, which also means the
 *                       inherited node-mode variable must not be passed on
 */
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from 'node:net'

const [parentPidRaw, portRaw, file, argsJson, cwd, viaShellRaw, logPath, nodeModeRaw] = process.argv.slice(2)
const parentPid = Number(parentPidRaw)
const port = Number(portRaw)
const viaShell = viaShellRaw === 'true'
// A Host that predates this argument always replayed its own invocation, and
// that invocation is always a Node entry point.
const nodeMode = nodeModeRaw !== 'false'
/**
 * The process that spawned this helper: the Host, which owns the port and is
 * the one process a plain launch has to replace.
 */
const hostPid = process.ppid
const startedAt = Date.now()

const note = (line) => {
  try {
    appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`)
  } catch {
    // Logging is diagnostics only; a restart must never fail because of it.
  }
}

let args
try {
  args = JSON.parse(argsJson)
  if (!Array.isArray(args)) throw new TypeError('the argument list is not a JSON array')
} catch (error) {
  // The log file exists by now (the Host creates it before spawning), so this
  // failure is visible instead of the helper exiting without a trace.
  note(`could not read the replacement arguments: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Whether anything currently accepts a connection on the loopback port. */
const portBusy = () => new Promise((resolve) => {
  if (!Number.isInteger(port) || port <= 0) {
    resolve(false)
    return
  }
  const probe = connect({ host: '127.0.0.1', port })
  const done = (value) => {
    probe.destroy()
    resolve(value)
  }
  probe.once('connect', () => { done(true) })
  probe.once('error', () => { done(false) })
  setTimeout(() => { done(false) }, 400)
})

/** Whether the port is free to bind again. */
const portFree = async () => !await portBusy()

/** Whether the pid is still running. */
const pidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * The Windows `taskkill` to use.
 *
 * Resolved through the system directory rather than PATH: a writable directory
 * earlier on PATH would otherwise decide which executable this helper runs.
 */
const taskkill = process.platform === 'win32'
  ? (() => {
      const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
      const candidate = join(systemRoot, 'System32', 'taskkill.exe')
      return existsSync(candidate) ? candidate : 'taskkill'
    })()
  : null

/**
 * End one process, optionally forcing it.
 *
 * Never with `/T`: the process this helper has to end is the helper's own
 * ancestor, so a tree kill takes the helper down before it can start the
 * replacement and the restart silently does nothing. The two processes that
 * matter, the application shell and the Host that owns the port, are named and
 * ended by pid instead.
 *
 * When `force` is false, Windows asks nicely first (`taskkill`, no `/F`). That
 * reaches a console process's shutdown, but not the DSH desktop shell: its
 * own close handler hides the window to the tray. The application is therefore
 * ended with `force` on Windows by the caller, while POSIX uses signals.
 * @param pid - the process to end.
 * @param force - whether to escalate to an unconditional kill.
 */
const endProcess = (pid, force) => {
  if (!Number.isInteger(pid) || pid <= 0) return
  if (process.platform === 'win32') {
    const result = spawnSync(taskkill, ['/PID', String(pid), ...force ? ['/F'] : []], { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
    note(`taskkill ${force ? '/F ' : ''}(pid ${String(pid)}) exited with ${String(result.status)}`)
    return
  }
  try {
    process.kill(pid, force ? 'SIGKILL' : 'SIGTERM')
    note(`${force ? 'SIGKILL' : 'SIGTERM'} sent to ${String(pid)}`)
  } catch (error) {
    note(`signal to ${String(pid)} failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Wait for a condition, reporting whether it became true inside the window. */
const waitFor = async (condition, windowMs, stepMs = 250) => {
  const deadline = Date.now() + windowMs
  while (Date.now() < deadline) {
    if (await condition()) return true
    await sleep(stepMs)
  }
  return await condition()
}

const main = async () => {
  note(`helper up (pid ${process.pid}) replacing process tree ${parentPid} on port ${String(port)}`)
  note(`application: ${file} ${JSON.stringify(args)} (cwd ${cwd}, shell ${String(viaShell)}, node mode ${String(nodeMode)})`)

  // 0. Take the desktop application down.
  //
  //    On Windows do not start with a graceful `taskkill`: the DSH shell
  //    handles the resulting WM_CLOSE by hiding its window to the tray (its
  //    BrowserWindow close handler calls preventDefault unless the shell is
  //    already quitting). The process and its port stay alive, the window
  //    vanishes for the whole grace period, and the old instance is force-ended
  //    anyway once that expires. That made the restart look finished while the
  //    old app was still there. Go straight to the forced end by pid; the Host
  //    is normally stopped with the shell, and step 1 below is the fallback if
  //    it survives.
  //
  //    On POSIX the signal does reach Electron's own shutdown path, so keep the
  //    graceful-first attempt there.
  if (!nodeMode) {
    if (process.platform === 'win32') {
      note(`ending the desktop application ${String(parentPid)} directly; the shell hides on WM_CLOSE instead of quitting`)
      endProcess(parentPid, true)
    } else {
      note(`asking the application ${String(parentPid)} to close`)
      endProcess(parentPid, false)
      const closed = await waitFor(async () => !pidAlive(parentPid) && await portFree(), 12_000)
      if (!closed) {
        note(`application ${String(parentPid)} did not close on request; ending it and host ${String(hostPid)}`)
        endProcess(parentPid, true)
        endProcess(hostPid, true)
      }
    }
  }

  // 1. The listener has to stop answering before anything is started: a
  //    replacement that binds first dies on EADDRINUSE. The Host owns it, so
  //    the Host is the one process worth ending here.
  const released = await waitFor(portFree, 60_000)
  if (!released) {
    note(`port ${String(port)} is still answering; ending host ${String(hostPid)}`)
    endProcess(hostPid, false)
    if (!await waitFor(portFree, 5_000)) endProcess(hostPid, true)
    await waitFor(portFree, 5_000)
  } else {
    note('the old listener stopped answering')
  }

  // 2. Wait for the application to finish quitting. If it is still there, end
  //    it rather than leave it running with a dead backend.
  let gone = await waitFor(() => Promise.resolve(!pidAlive(parentPid)), 90_000)
  if (!gone) {
    note(`application ${String(parentPid)} is still alive; ending it`)
    endProcess(parentPid, false)
    gone = await waitFor(() => Promise.resolve(!pidAlive(parentPid)), 10_000)
    if (!gone) {
      endProcess(parentPid, true)
      gone = await waitFor(() => Promise.resolve(!pidAlive(parentPid)), 10_000)
    }
  }
  note(gone
    ? `process tree ${parentPid} is gone`
    : `process tree ${parentPid} could NOT be removed`)

  // Starting a second instance while the old one still owns the single-instance
  // lock would make the replacement exit at once, so stopping here is the one
  // outcome worth refusing: the log then carries the reason instead of a
  // confusing silence.
  if (!gone || !await portFree()) {
    note('refusing to start the replacement: the old application is still there')
    return
  }

  await sleep(600)

  // 3. Start the replacement.
  const childEnv = { ...process.env }
  if (!nodeMode) {
    // The desktop Host runs with this variable set; passing it on would start
    // the application as a headless Node process all over again.
    delete childEnv.ELECTRON_RUN_AS_NODE
  }
  let child
  try {
    child = spawn(file, args, {
      cwd,
      detached: true,
      // The desktop application must inherit a normal window state: a hidden
      // start hides the window the replacement is supposed to open. Only a
      // Node-mode replacement is a console process worth hiding.
      windowsHide: nodeMode,
      // Piped stdio would leave this helper alive for as long as the
      // replacement runs (nothing ever reads those pipes) and a full pipe
      // would block the restarted Harness. Ignored handles keep the helper a
      // pure starter that exits the moment the replacement is up.
      stdio: 'ignore',
      env: childEnv,
      shell: viaShell,
    })
  } catch (error) {
    note(`could not start the replacement: ${error instanceof Error ? error.message : String(error)}`)
    return
  }
  child.on('error', (error) => {
    note(`replacement error: ${error instanceof Error ? error.message : String(error)}`)
  })
  child.unref()
  note(`replacement started (pid ${String(child.pid)})`)

  // 4. A startup that dies at once is a verdict, not a wait.
  await sleep(3_000)
  if (child.exitCode !== null) {
    note(`the replacement exited immediately with code ${String(child.exitCode)}`)
    return
  }
  const serving = await waitFor(portBusy, 90_000, 500)
  note(serving
    ? `restart complete in ${String(Math.round((Date.now() - startedAt) / 1000))}s: port ${String(port)} is serving again`
    : `the replacement never answered on port ${String(port)} within 90s (exit ${String(child.exitCode)})`)
}

main().catch((error) => {
  note(`helper failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
})

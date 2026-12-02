/**
 * Host half of the one-click restart plugin: it owns the restart endpoint and
 * the detached helper that outlives this process.
 *
 * The Host cannot relaunch the application it runs inside, so the split is:
 *
 *   - the Host answers the click and hands the helper the invocation the
 *     application itself must be restarted with, never its own (see
 *     `replacementInvocation`);
 *   - the detached helper (started before any of that) closes the application
 *     and starts that invocation again, which is what actually brings the
 *     Harness back.
 *
 * Closing the application is the helper's job and not the Host's: under the
 * desktop shell a Host that leaves first is reported as a crash, and a Host
 * that restarts itself instead comes back as a windowless backend holding the
 * port. Closing the whole tree takes both processes down in one step.
 *
 * The endpoint is guarded the way every other route in this application is:
 * the composition's `connection` service answers first, so the Host/Origin
 * fence and the browser session each keep their one home. Doing that by hand
 * is how a button works in a browser and fails in the desktop shell, whose
 * forwarding proxy strips Origin before the request reaches this process.
 *
 * @module dsh-one-click-restart
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { createLogFile, createRestartGuard, drainWithTimeout } from './restart-utils.mjs'

/** Loader identity for this plugin row. */
export const name = 'dsh-one-click-restart'

/**
 * This plugin's switch.
 *
 * `enabled` is the whole public surface on purpose: a restart button has
 * exactly one thing worth configuring, and a feature that can be turned off
 * from the Plugins page needs no second control. Turning it off disposes this
 * row, which unregisters the endpoint with it — nothing of this plugin stays
 * behind, so it cannot collide with a restart feature the Harness ships later.
 */
export const Config = z.object({
  enabled: z.boolean().description('注册重启按钮与重启端点').default(true),
})

/**
 * Services this plugin waits for before it activates.
 *
 * The web server owns the listening socket and only becomes available once
 * its asynchronous listen resolves, so a plugin that activates earlier sees
 * no carrier to register on. Declaring the dependency defers activation until
 * the route carrier exists, which is how every shipped route owner does it.
 * The connection service carries the route fence and the browser session for
 * that carrier, so it joins the same declaration.
 */
export const inject = ['webServer', 'connection']

/**
 * Whether this process is the desktop Host: the Electron shell starts it as a
 * Node child of the application executable, which is exactly what an inherited
 * ELECTRON_RUN_AS_NODE means. A plain `dsh` launch carries no such marker, and
 * there the process being replaced is the whole application.
 */
const desktopHost = process.env.ELECTRON_RUN_AS_NODE !== undefined

/** The route this plugin owns; the Client half calls it to request a restart. */
const RESTART_PATH = '/__local-restart'

/** The whole helper API, as the Client half uses it. */
const API = {
  restart: `${RESTART_PATH}/restart`,
  ping: `${RESTART_PATH}/ping`,
}

/**
 * Why this request may not restart the Harness, or undefined when it may.
 *
 * The composition's `connection` service owns both halves of that answer: its
 * Host/Origin fence refuses DNS rebinding and cross-site callers, and its
 * browser session refuses every caller that does not carry this launch's
 * credential. A fence written here cannot match it: the desktop shell
 * forwards the page's requests through its own proxy, which strips Origin and
 * installs that credential on the way in, so the request that arrives is not
 * the request the page sent.
 * @param ctx - Host context carrying the connection service.
 * @param request - the incoming restart request.
 * @returns the rejection status the route answers with, or undefined.
 */
function restartRejection(ctx, request) {
  return ctx.connection.requestRejection(request)
}

/**
 * Send a small JSON response and end it.
 *
 * `close` is for rejected callers: their request body is never read, so the
 * connection is closed once the answer is on the wire instead of waiting for a
 * body that may never arrive.
 */
function sendJson(response, status, body, close = false) {
  const text = JSON.stringify(body)
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  }
  if (close) {
    headers.connection = 'close'
    response.once('finish', () => response.destroy?.())
  }
  response.writeHead(status, headers)
  response.end(text)
}

/**
 * What the replacement must be started with.
 *
 * The desktop Host cannot replay its own invocation: the shell starts it as
 * `DeepSeek Harness.exe <host entry> ...` with ELECTRON_RUN_AS_NODE set, so
 * `process.execPath` plus `process.argv.slice(1)` starts a second, windowless
 * Host. That process keeps the port and makes every later launch of the
 * application die on EADDRINUSE. The application itself is this same
 * executable started with no arguments from its own directory, exactly as its
 * shortcut starts it, and the helper drops the node-mode variable to match.
 *
 * A plain `dsh` launch is the other way round: there the process being replaced
 * is the whole application, so replaying this exact invocation is right, and a
 * `.cmd`/`.bat` shim says it needs a shell.
 * @returns the executable, its arguments, the working directory, whether a shell is required, and whether the replacement runs in Node mode.
 */
function replacementInvocation() {
  if (desktopHost) {
    return {
      file: process.execPath,
      args: [],
      cwd: dirname(process.execPath),
      viaShell: false,
      nodeMode: false,
    }
  }
  const file = process.execPath
  const args = process.argv.slice(1)
  const viaShell = process.platform === 'win32' && /\.(?:cmd|bat)$/iu.test(file)
  return { file, args, cwd: process.cwd(), viaShell, nodeMode: true }
}

/**
 * Start the detached helper that replaces this process.
 *
 * `detached` + `unref` + ignored stdio is what keeps it alive past the death of
 * the process that spawned it, and Node runs the script with no console on
 * Windows. The process tree it waits on is this process's parent: the shell
 * that owns the window and the lifecycle, or a launcher for a plain launch.
 * Under the desktop shell that tree is the application, and closing it is how
 * the restart begins; everywhere else the tree is left to quit on its own.
 * @param logPath - file the helper appends its progress to.
 * @param logger - Host logger, used to report a spawn failure that arrives asynchronously.
 * @returns the helper pid, or undefined when it could not be started.
 */
function spawnRestartHelper(logPath, logger) {
  const { file, args, cwd, viaShell, nodeMode } = replacementInvocation()
  const helper = fileURLToPath(new URL('./restart-helper.mjs', import.meta.url))
  // An incomplete install (the helper was not published or was deleted) would
  // otherwise shut the application down with nothing left to start it again.
  if (!existsSync(helper)) {
    logger?.warn?.(`restart-button: restart helper is missing at ${helper}`)
    return undefined
  }
  const child = spawn(process.execPath, [
    helper,
    String(process.ppid),
    String(serverPort ?? 0),
    file,
    JSON.stringify(args),
    cwd,
    String(viaShell),
    logPath,
    String(nodeMode),
  ], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env,
  })
  // Spawn failures (ENOENT, EACCES, antivirus blocks) arrive as an 'error'
  // event, not as a throw. Without a listener that event crashes this process;
  // with it, the caller is told the helper never started and can answer 500
  // instead of 202 followed by an application that never comes back.
  child.once('error', (error) => {
    logger?.warn?.(`restart-button: restart helper failed to start: ${error instanceof Error ? error.message : String(error)}`)
  })
  if (child.pid === undefined) return undefined
  child.unref()
  return child.pid
}

/**
 * Leave the IPC channel this Host was spawned with.
 *
 * Closing the channel is how this process tells its shell "I am done": the
 * shell's own disconnect handler stops the application the documented way. A
 * Host with no channel (a plain `dsh web` launched from a terminal) simply
 * exits, and the helper does the rest.
 * @param deadlineMs - how long to give the shell before exiting anyway.
 */
function leaveParentChannel(deadlineMs) {
  try {
    if (typeof process.disconnect === 'function' && process.channel !== undefined) process.disconnect()
  } catch {
    // A channel that is already closed is the outcome we wanted.
  }
  setTimeout(() => {
    // The shell may still be tearing down when this fires; the helper waits for
    // it to be gone, so leaving now is safe either way.
    process.exit(0)
  }, deadlineMs)
}

/** The port this Harness serves on; the helper waits for it to be released. */
let serverPort

/**
 * Register the restart endpoint for the lifetime of this plugin row.
 * @param ctx - Host context carrying the web server.
 * @param config - validated row config; `enabled: false` leaves the composition untouched.
 */
export function apply(ctx, config) {
  if (config?.enabled === false) {
    ctx.logger?.info?.('restart-button: disabled by config; no endpoint registered')
    return
  }
  const webServer = ctx.webServer
  serverPort = webServer.port
  // One restart at a time: two clicks (or two tabs) must not spawn two helpers
  // that race for the single-instance lock and the port.
  const restartGuard = createRestartGuard()
  ctx.effect(() => webServer.register({
    kind: 'prefix',
    path: RESTART_PATH,
    handler: async (request, response) => {
      const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      if (path === API.ping) {
        sendJson(response, 200, { ok: true, port: serverPort ?? 0 })
        return
      }
      if (path !== API.restart) {
        sendJson(response, 404, { error: 'unknown restart endpoint' })
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'restart requires POST' }, true)
        return
      }
      // Authorize before reading the body: an unauthenticated caller must not
      // be able to hold a connection open by never finishing its request.
      const rejection = restartRejection(ctx, request)
      if (rejection !== undefined) {
        sendJson(response, rejection, {
          error: rejection === 401
            ? 'restart requires the session that owns this application'
            : 'restart is limited to this application on loopback',
        }, true)
        return
      }
      if (!restartGuard.begin()) {
        sendJson(response, 409, { error: 'a restart is already in progress' }, true)
        return
      }
      await drainWithTimeout(request)
      let logPath
      let helperPid
      try {
        logPath = createLogFile(tmpdir())
        helperPid = spawnRestartHelper(logPath, ctx.logger)
      } catch (error) {
        restartGuard.finish()
        sendJson(response, 500, {
          error: `could not start the restart helper: ${error instanceof Error ? error.message : String(error)}`,
        })
        return
      }
      if (helperPid === undefined) {
        restartGuard.finish()
        sendJson(response, 500, { error: 'the restart helper did not start; nothing was restarted' })
        return
      }
      ctx.logger?.info?.(`restart-button: restart scheduled (helper ${String(helperPid)}), log ${logPath}`)
      sendJson(response, 202, {
        ok: true,
        port: serverPort ?? 0,
        helperPid: helperPid ?? null,
        log: logPath,
      })
      // Answer first, then go: the page has to learn the restart was accepted.
      setTimeout(() => {
        if (!desktopHost) {
          leaveParentChannel(250)
          return
        }
        // Under the desktop shell the helper closes the whole tree, this Host
        // included, so the shell never watches its backend leave first, the one
        // outcome it reports as a crash. Staying connected is what keeps this
        // process quiet until it goes down with the application; the timer is
        // only the fallback for a helper that never got that far.
        setTimeout(() => {
          leaveParentChannel(250)
        }, 15_000)
      }, 250)
    },
  }), 'restart-button: restart endpoint')
}

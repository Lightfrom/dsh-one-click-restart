/**
 * Small, dependency-free pieces of the restart path that are worth testing in
 * isolation: the single-flight guard, the log file, and the bounded body drain.
 *
 * Keeping them here instead of inline in the Host half means the tests can
 * import pure functions without importing the plugin entry point (which needs
 * the Harness runtime and its schema library).
 *
 * @module dsh-one-click-restart/restart-utils
 */
import { closeSync, openSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A one-slot guard so two clicks cannot start two restarts.
 *
 * The first caller wins; everyone else is told a restart is already in flight.
 * `finish()` exists for the failure path: a restart that never started must not
 * lock the button forever.
 * @returns a guard with `begin`, `finish`, and an `inFlight` getter.
 */
export function createRestartGuard() {
  let inFlight = false
  return {
    /** Claim the slot. Returns false when a restart already holds it. */
    begin() {
      if (inFlight) return false
      inFlight = true
      return true
    },
    /** Release the slot after a failed attempt. */
    finish() {
      inFlight = false
    },
    /** Whether a restart is currently in flight. */
    get inFlight() {
      return inFlight
    },
  }
}

/**
 * Create this restart's log file and return its path.
 *
 * `wx` is the point: the file must not already exist. A predictable name under
 * a shared temporary directory can otherwise be pre-created as a symlink by
 * another local user, and the helper's appends would land in a file of their
 * choosing. On collision the name gains a suffix and the create is retried.
 * @param dir - the temporary directory to create the log in.
 * @param now - the timestamp to name the file after.
 * @returns the path of the newly created, empty log file.
 */
export function createLogFile(dir, now = new Date()) {
  const stamp = now.toISOString().replaceAll(':', '-').replace(/\..+$/u, '')
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${String(process.pid)}-${String(attempt)}`
    const path = join(dir, `dsh-restart-${stamp}${suffix}.log`)
    try {
      closeSync(openSync(path, 'wx'))
      return path
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
    }
  }
  throw new Error(`could not create a fresh restart log under ${dir}`)
}

/**
 * Read and discard the request body, giving up after `timeoutMs`.
 *
 * Only authorized callers get drained at all (the check runs before this), and
 * the bound keeps a half-open body from holding the connection.
 * @param request - the incoming request.
 * @param timeoutMs - maximum time to spend draining.
 * @returns a promise that resolves when the body is gone or the time is up.
 */
export function drainWithTimeout(request, timeoutMs = 2_000) {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      request.destroy?.()
      done()
    }, timeoutMs)
    timer.unref?.()
    request.once('end', done)
    request.once('error', done)
    request.resume()
  })
}

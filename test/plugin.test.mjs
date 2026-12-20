/**
 * Structural and contract tests for the published plugin.
 *
 * These run without a Harness instance: they check the package the installer
 * will actually consume (manifest, bundle patch, locale catalogs, shipped
 * runtime files), the dictionary parity of the two sidebar labels, the
 * dependency completeness of the Host and helper modules, that the restart
 * endpoint stays behind the framework's required-auth fence, and that the page
 * stops polling when the Host refuses the restart. Live behaviour is covered by
 * the manual check in docs/verification.md.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync, readdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { createLogFile, createRestartGuard, drainWithTimeout } from '../restart-utils.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(root, path), 'utf8')
const manifest = JSON.parse(read('package.json'))

/** Published files, with directories expanded, so the audits see exactly what ships. */
const shippedFiles = (() => {
  const out = []
  const visit = (entry) => {
    const path = join(root, entry)
    assert.ok(existsSync(path), `published path is missing: ${entry}`)
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path, { recursive: true })) {
        const child = join(entry, String(name))
        if (statSync(join(root, child)).isFile()) out.push(child)
      }
    } else {
      out.push(entry)
    }
  }
  for (const entry of Array.isArray(manifest.files) ? manifest.files : []) visit(entry)
  return out
})()

test('manifest declares a complete, installable DSH bundle', () => {
  assert.equal(typeof manifest.name, 'string')
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/u)
  assert.notEqual(manifest.private, true)
  assert.equal(manifest.type, 'module')
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.dsh.manifestVersion, 1)
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'))
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  for (const entry of ['.', './client', './icon', './package.json']) {
    assert.ok(existsSync(join(root, manifest.exports[entry])), `export ${entry} does not resolve`)
  }
})

test('the bundle patch inserts exactly this package', () => {
  const patch = read(manifest.dsh.bundle.patch)
  assert.match(patch, /- insert:/u)
  assert.ok(patch.includes(`name: '${manifest.name}'`), 'patch name must equal the package name')
})

test('every published file exists and the runtime files are published', () => {
  assert.ok(shippedFiles.length >= 5)
  for (const path of ['index.js', 'client.js', 'restart-helper.mjs', 'restart-utils.mjs', 'cordis.patch.yml', 'icon.svg']) {
    assert.ok(manifest.files.includes(path), `${path} must be listed in "files"`)
    assert.ok(existsSync(join(root, path)))
  }
})

test('both locale catalogs describe the plugin card', () => {
  for (const locale of ['zh', 'en']) {
    const meta = JSON.parse(read(`locale/${locale}.json`)).meta
    assert.ok(meta.title.length > 0, `${locale} title is empty`)
    assert.ok(meta.description.length > 0, `${locale} description is empty`)
  }
})

test('the zh and en button dictionaries share one key set', () => {
  const source = read('client.js')
  const keysOf = (name) => {
    const marker = `const ${name} = {`
    const start = source.indexOf(marker)
    assert.ok(start >= 0, `client.js has no "${name}" dictionary`)
    let depth = 0
    let quote = ''
    let end = -1
    for (let index = start + marker.length - 1; index < source.length; index += 1) {
      const char = source[index]
      if (quote !== '') {
        if (char === '\\') index += 1
        else if (char === quote) quote = ''
        continue
      }
      if (char === "'" || char === '"' || char === '`') quote = char
      else if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) {
          end = index
          break
        }
      }
    }
    assert.ok(end > start, `could not find the end of the "${name}" dictionary`)
    return [...source.slice(start, end).matchAll(/^ {6}([A-Za-z_$][\w$]*):/gmu)].map((match) => match[1])
  }
  const zh = keysOf('zh')
  const en = keysOf('en')
  assert.ok(zh.length >= 4, 'the dictionaries must carry the button labels')
  assert.deepEqual(en, zh, 'en keys must match zh keys, in the same order')
})

test('Host and helper imports are builtins, local modules, or declared peer dependencies', () => {
  for (const file of ['index.js', 'restart-helper.mjs', 'restart-utils.mjs']) {
    const imports = [...read(file).matchAll(/^import .* from '([^']+)'/gmu)].map((match) => match[1])
    assert.ok(imports.length > 0, `${file} must import its dependencies explicitly`)
    for (const specifier of imports) {
      if (specifier.startsWith('node:')) continue
      if (specifier.startsWith('./')) {
        assert.ok(existsSync(join(root, specifier)), `${file} imports missing local module "${specifier}"`)
        continue
      }
      const declared = manifest.dependencies?.[specifier] ?? manifest.peerDependencies?.[specifier]
      assert.ok(declared, `${file} imports undeclared dependency "${specifier}"`)
    }
  }
})

test('the restart endpoint stays behind the framework auth fence', () => {
  const host = read('index.js')
  assert.match(host, /export const inject = \['webServer'\]/u)
  assert.doesNotMatch(host, /requestRejection/u, 'the removed connection.requestRejection API must not be called')
  assert.doesNotMatch(host, /ctx\.connection/u, 'the plugin must not reach into the connection service directly')
  assert.match(
    host,
    /webServer\.register\(\{\s*kind: 'prefix',\s*path: RESTART_PATH,\s*auth: 'required',/u,
    'the route must declare the framework auth policy explicitly',
  )
  assert.match(host, /request\.method !== 'POST'/u)
  assert.match(host, /auth: 'required'/u, 'the restart route must never be anonymous')
  assert.match(host, /409/u, 'a second restart must be refused while one is in flight')
  // An incomplete install must not stop the application with no replacement.
  assert.match(host, /existsSync\(helper\)/u)
  assert.match(host, /helperPid === undefined/u)
})

test('Windows ends the desktop application directly instead of waiting on the tray-hiding close', () => {
  const helper = read('restart-helper.mjs')
  assert.match(
    helper,
    /if \(process\.platform === 'win32'\) \{\s*note\(`ending the desktop application[^`]*`\)\s*endProcess\(parentPid, true\)\s*\} else \{/u,
    'on Windows the helper must force-end the desktop app without the WM_CLOSE grace wait',
  )
  assert.match(helper, /endProcess\(parentPid, false\)/u, 'POSIX keeps the graceful close attempt')
  assert.doesNotMatch(
    helper,
    /if \(!nodeMode\) \{\s*note\(`asking the application/u,
    'the desktop branch must not start by asking the shell to close',
  )
})

test('the client stops polling when the Host refuses the restart', () => {
  const source = read('client.js')
  assert.match(
    source,
    /if \(!response\.ok\) \{\s*store\.set\('failed'\)\s*return\s*\}/u,
    'a non-2xx response must surface as failed instead of starting the 180 second poll',
  )
})

test('the restart guard allows one restart at a time', () => {
  const guard = createRestartGuard()
  assert.equal(guard.inFlight, false)
  assert.equal(guard.begin(), true)
  assert.equal(guard.begin(), false, 'a second click must not start a second restart')
  assert.equal(guard.inFlight, true)
  guard.finish()
  assert.equal(guard.inFlight, false)
  assert.equal(guard.begin(), true, 'a failed attempt must release the slot')
})

test('the log file is created exclusively and never reuses an existing path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-restart-test-'))
  try {
    const now = new Date('2026-01-02T03:04:05.678Z')
    const first = createLogFile(dir, now)
    const second = createLogFile(dir, now)
    assert.notEqual(first, second, 'a collision must produce a new path, not reuse the existing file')
    for (const path of [first, second]) {
      assert.ok(existsSync(path))
      assert.equal(statSync(path).size, 0)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the body drain ends on its own and never waits forever', async () => {
  const closed = new PassThrough()
  closed.end()
  await drainWithTimeout(closed, 500)

  // The drain timer is unref'd on purpose: it must never be the reason the
  // process stays alive. This test therefore keeps the event loop open itself,
  // exactly as the Host's listening socket does in production.
  const keepAlive = setInterval(() => {}, 50)
  try {
    const stalled = new PassThrough()
    const startedAt = Date.now()
    await drainWithTimeout(stalled, 100)
    assert.ok(Date.now() - startedAt < 2_000, 'a body that never arrives must not hold the connection')
  } finally {
    clearInterval(keepAlive)
  }
})

test('packaging gate passes (manifest, files, patch, locale, secrets)', () => {
  const result = spawnSync(process.execPath, ['scripts/verify-package.mjs'], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stdout, /passed/u)
})

test('no credential material or developer home path ships', () => {
  const patterns = [
    /sk-[A-Za-z0-9_-]{20,}/u,
    /ghp_[A-Za-z0-9]{20,}/u,
    /github_pat_[A-Za-z0-9_]{20,}/u,
    /AKIA[0-9A-Z]{16}/u,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
    /Bearer\s+[A-Za-z0-9._~+/-]{20,}/u,
    /[A-Za-z]:\\Users\\[^\\\s]+/u,
    /(?<![\w.-])\/Users\/[A-Za-z0-9._-]+/u,
  ]
  for (const path of shippedFiles) {
    const text = read(path)
    for (const pattern of patterns) {
      assert.doesNotMatch(text, pattern, `${path} must not contain credential or personal-path material`)
    }
  }
})

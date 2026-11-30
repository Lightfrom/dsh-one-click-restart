/**
 * Packaging gate: fails the build when the published tarball would be
 * incomplete, mis-declared, or would ship something private.
 *
 * Run by `prepack`, so `npm pack` / `pnpm pack` cannot produce an artifact
 * that this script has not approved. Every check reads the files that `files`
 * actually publishes, not the developer's working tree.
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const fail = (message) => failures.push(message)
const read = (path) => readFileSync(join(root, path), 'utf8')

const manifest = JSON.parse(read('package.json'))
const NAME = manifest.name

/* 1. Manifest identity. */
for (const field of ['name', 'version', 'description', 'license', 'type']) {
  if (!manifest[field]) fail(`package.json is missing "${field}"`)
}
if (manifest.private === true) fail('package.json is marked private; a distributable plugin must not be')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(manifest.version)) {
  fail(`version "${manifest.version}" is not a valid semver release`)
}
if (!manifest.dsh?.bundle?.patch) fail('package.json dsh.bundle.patch is missing')
if (manifest.dsh?.manifestVersion !== 1) fail('package.json dsh.manifestVersion must be 1')
if (manifest.dsh?.client?.platform !== 'web') fail('package.json dsh.client.platform must be "web"')

/* 2. Every published path exists, and every runtime file is published. */
const published = Array.isArray(manifest.files) ? manifest.files : []
if (published.length === 0) fail('package.json "files" is empty')
for (const entry of published) {
  if (!existsSync(join(root, entry))) fail(`"files" entry does not exist: ${entry}`)
}
for (const entry of ['.', './client']) {
  const target = manifest.exports?.[entry]
  if (typeof target !== 'string') fail(`exports["${entry}"] is missing`)
  else if (!existsSync(join(root, target))) fail(`exports["${entry}"] points at a missing file: ${target}`)
}
if (!published.includes('restart-helper.mjs')) {
  fail('restart-helper.mjs must be published: the Host starts it at runtime')
}

/* 3. The bundle patch must insert exactly this package. */
const patch = read(manifest.dsh.bundle.patch)
if (!patch.includes(`name: '${NAME}'`)) fail(`bundle patch does not insert "${NAME}"`)

/* 4. Both locale catalogs must describe the plugin card. */
for (const locale of ['zh', 'en']) {
  const path = `locale/${locale}.json`
  if (!existsSync(join(root, path))) {
    fail(`missing locale catalog: ${path}`)
    continue
  }
  const meta = JSON.parse(read(path)).meta
  if (typeof meta?.title !== 'string' || meta.title.trim() === '') fail(`${path} meta.title is missing`)
  if (typeof meta?.description !== 'string' || meta.description.trim() === '') fail(`${path} meta.description is missing`)
}

/* 5. The published text must not carry credentials or a developer's home path. */
const expand = (entry) => {
  const path = join(root, entry)
  if (!existsSync(path) || !statSync(path).isDirectory()) return [entry]
  return readdirSync(path, { recursive: true })
    .map((relativePath) => join(entry, String(relativePath)))
    .filter((candidate) => statSync(join(root, candidate)).isFile())
}
const shipped = [...new Set([...published.flatMap(expand), 'package.json', manifest.dsh.bundle.patch])]
const patterns = [
  [/sk-[A-Za-z0-9_-]{20,}/u, 'an API key in the "sk-" format'],
  [/ghp_[A-Za-z0-9]{20,}/u, 'a GitHub personal access token'],
  [/github_pat_[A-Za-z0-9_]{20,}/u, 'a GitHub fine-grained token'],
  [/AKIA[0-9A-Z]{16}/u, 'an AWS access key id'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/u, 'a private key'],
  [/Bearer\s+[A-Za-z0-9._~+/-]{20,}/u, 'a bearer token'],
  [/[A-Za-z]:\\Users\\[^\\\s]+/u, 'an absolute Windows user path'],
  [/(?<![\w.-])\/Users\/[A-Za-z0-9._-]+/u, 'an absolute macOS user path'],
]
for (const entry of shipped) {
  if (!existsSync(join(root, entry))) continue
  const text = read(entry)
  for (const [pattern, label] of patterns) {
    if (pattern.test(text)) fail(`${entry} contains ${label}`)
  }
}

if (failures.length > 0) {
  console.error(`✗ ${NAME}: packaging check failed`)
  for (const message of failures) console.error(`  - ${message}`)
  process.exitCode = 1
} else {
  console.log(`✓ ${NAME}@${manifest.version}: manifest, files, patch, locale and secret checks passed`)
}

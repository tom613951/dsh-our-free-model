import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readProductionBundle } from '../production-bundle.mjs'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))

function linkEntry(relative, storeRoot, pkgRoot) {
  const source = path.join(repoRoot, relative)
  const stat = fs.lstatSync(source)
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      linkEntry(`${relative}/${entry.name}`, storeRoot, pkgRoot)
    }
    return
  }
  if (!stat.isFile()) return
  const backed = path.join(storeRoot, relative)
  const target = path.join(pkgRoot, relative)
  fs.mkdirSync(path.dirname(backed), { recursive: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(source, backed)
  fs.linkSync(backed, target)
  assert.equal(fs.lstatSync(target).nlink, 2, `expected store hardlink for ${relative}`)
}

test('shipped consumer verifier and native bundle accept pnpm store hardlinks while still rejecting symlinks and tampering', t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-pnpm-hardlink-'))
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }))

  const storeRoot = path.join(scratch, 'pnpm-store')
  const pkgRoot = path.join(scratch, '.pnpm/dsh-our-free-model/node_modules/dsh-our-free-model')
  const linkedEntryDir = path.join(scratch, 'node_modules/dsh-our-free-model')
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))

  for (const relative of ['package.json', ...pkg.files]) {
    linkEntry(relative, storeRoot, pkgRoot)
  }
  linkEntry('src/plugin-platform/artifacts/index.mjs', storeRoot, pkgRoot)
  linkEntry('src/plugin-platform/production-bundle.mjs', storeRoot, pkgRoot)

  fs.mkdirSync(path.dirname(linkedEntryDir), { recursive: true })
  fs.symlinkSync(pkgRoot, linkedEntryDir, process.platform === 'win32' ? 'junction' : 'dir')

  const pluginEntryUrl = pathToFileURL(path.join(linkedEntryDir, 'index.js')).href
  const hostModuleUrl = pathToFileURL(path.join(linkedEntryDir, 'src/plugin-platform/dist/host.mjs')).href
  const sourceVerifierUrl = pathToFileURL(path.join(pkgRoot, 'src/plugin-platform/artifacts/index.mjs')).href
  const expectedActive = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vendor/ofm-native/active.json'), 'utf8'))

  const runChild = code => spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: os.tmpdir(),
    env: { ...process.env, PATH: '', NODE_PATH: '', NODE_OPTIONS: '' },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20000,
  })

  // 1. Importing plugin index.js and dist/host.mjs through the pnpm symlink with nlink === 2 files succeeds.
  const okRun = runChild(`
    const plugin = await import(${JSON.stringify(pluginEntryUrl)});
    const mod = await import(${JSON.stringify(hostModuleUrl)});
    const bundle = mod.readProductionBundle();
    const { artifactVerifierBinding } = await import(${JSON.stringify(sourceVerifierUrl)});
    const binding = artifactVerifierBinding();
    console.log(JSON.stringify({ name: plugin.name, digest: bundle.digest, packages: bundle.packages.length, verifiedFiles: binding.files }));
  `)
  assert.equal(okRun.status, 0, okRun.stderr + okRun.stdout)
  const okPayload = JSON.parse(okRun.stdout)
  assert.equal(okPayload.name, 'our-free-model')
  assert.equal(okPayload.digest, expectedActive.bundleDigest)
  assert.ok(okPayload.packages > 0)
  assert.ok(okPayload.verifiedFiles > 0)

  // 2. Hardlinked readProductionBundle directly succeeds with nlink === 2.
  const directBundle = readProductionBundle(path.join(pkgRoot, 'vendor/ofm-native'))
  assert.equal(directBundle.digest, expectedActive.bundleDigest)

  // 3. Symlink/junction inside consumer/ is still refused.
  const outsideDir = path.join(scratch, 'outside')
  fs.mkdirSync(outsideDir, { recursive: true })
  const badLink = path.join(pkgRoot, 'src/plugin-platform/artifacts/consumer/symlinked')
  fs.symlinkSync(outsideDir, badLink, process.platform === 'win32' ? 'junction' : 'dir')
  const symRun = runChild(`
    try { await import(${JSON.stringify(sourceVerifierUrl)}); process.exitCode = 2; }
    catch (error) { console.log(error.code ?? ''); }
  `)
  assert.equal(symRun.status, 0, symRun.stderr)
  assert.equal(symRun.stdout.trim(), 'ARTIFACT_VERIFIER_SYMLINK')
  fs.unlinkSync(badLink)

  // 4. Unlocked file inside consumer/ is still refused.
  const unlockedFile = path.join(pkgRoot, 'src/plugin-platform/artifacts/consumer/extra.mjs')
  fs.writeFileSync(unlockedFile, '// extra\n')
  const extraRun = runChild(`
    try { await import(${JSON.stringify(sourceVerifierUrl)}); process.exitCode = 2; }
    catch (error) { console.log(error.code ?? ''); }
  `)
  assert.equal(extraRun.status, 0, extraRun.stderr)
  assert.equal(extraRun.stdout.trim(), 'ARTIFACT_VERIFIER_UNLOCKED_FILE')
  fs.unlinkSync(unlockedFile)

  // 5. Symlink/junction path into vendor/ofm-native is still refused even when targets are valid.
  const nativeRoot = path.join(pkgRoot, 'vendor/ofm-native')
  const symlinkedParent = path.join(scratch, 'linked-native')
  fs.symlinkSync(nativeRoot, symlinkedParent, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(
    () => readProductionBundle(symlinkedParent),
    error => error?.code === 'NATIVE_BUNDLE_PATH_UNSAFE',
  )
})

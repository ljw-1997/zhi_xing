import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPortableUpdateManifest } from '../scripts/build-portable-update-manifest.mjs'

const validInput = {
  version: '0.2.0',
  tag: 'v0.2.0',
  repository: 'ljw-1997/zhi_xing',
  executableName: 'zhi-xing-windows-x64-portable-v0.2.0.exe',
  executableSha256: 'a'.repeat(64),
  zipName: 'zhi-xing-windows-x64-portable-v0.2.0.zip',
  zipSha256: 'b'.repeat(64),
  builtAtUtc: '2026-12-22T03:00:00.000Z',
}

test('portable update manifest pins the release tag, platform, assets and hashes', () => {
  const manifest = buildPortableUpdateManifest(validInput)

  assert.equal(manifest.manifest_version, 1)
  assert.equal(manifest.product, 'zhi-xing')
  assert.equal(manifest.version, '0.2.0')
  assert.equal(manifest.release_tag, 'v0.2.0')
  assert.equal(manifest.release_channel, 'stable')
  assert.equal(manifest.platform, 'windows-x64')
  assert.equal(manifest.architecture, 'x86_64')
  assert.equal(manifest.package_type, 'portable')
  assert.equal(manifest.assets.executable.sha256, 'a'.repeat(64))
  assert.equal(manifest.assets.portable_zip.sha256, 'b'.repeat(64))
  assert.equal(
    manifest.assets.executable.download_url,
    'https://github.com/ljw-1997/zhi_xing/releases/download/v0.2.0/zhi-xing-windows-x64-portable-v0.2.0.exe',
  )
  assert.equal(
    manifest.manifest_signature.download_url,
    'https://github.com/ljw-1997/zhi_xing/releases/download/v0.2.0/latest.json.minisig',
  )
})

test('portable update manifest rejects a tag/version mismatch', () => {
  assert.throws(
    () => buildPortableUpdateManifest({ ...validInput, tag: 'v0.2.1' }),
    /release tag must exactly match/,
  )
})

test('portable update manifest rejects invalid hashes and asset names', () => {
  assert.throws(
    () => buildPortableUpdateManifest({ ...validInput, executableSha256: 'not-a-hash' }),
    /64-character SHA-256/,
  )
  assert.throws(
    () => buildPortableUpdateManifest({ ...validInput, zipName: 'latest.zip' }),
    /zipName must be/,
  )
})

test('portable update manifest rejects non-stable version strings and invalid repository names', () => {
  assert.throws(
    () => buildPortableUpdateManifest({ ...validInput, version: '0.2.0-rc.1', tag: 'v0.2.0-rc.1' }),
    /MAJOR\.MINOR\.PATCH/,
  )
  assert.throws(
    () => buildPortableUpdateManifest({ ...validInput, repository: 'not-a-repository' }),
    /owner\/name/,
  )
})

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

function requireString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(label + ' must be a non-empty string')
  }
  return value.trim()
}

function requireSha256(value, label) {
  const normalized = requireString(value, label).toLowerCase()
  if (!SHA256_PATTERN.test(normalized)) {
    throw new TypeError(label + ' must be a 64-character SHA-256 hex digest')
  }
  return normalized
}

export function buildPortableUpdateManifest({
  version,
  tag,
  repository,
  executableName,
  executableSha256,
  zipName,
  zipSha256,
  builtAtUtc,
}) {
  const normalizedVersion = requireString(version, 'version')
  const normalizedTag = requireString(tag, 'tag')
  const normalizedRepository = requireString(repository, 'repository')

  if (!VERSION_PATTERN.test(normalizedVersion)) {
    throw new TypeError('version must use MAJOR.MINOR.PATCH without a prerelease suffix')
  }
  if (normalizedTag !== 'v' + normalizedVersion) {
    throw new TypeError('release tag must exactly match v' + normalizedVersion)
  }
  if (!REPOSITORY_PATTERN.test(normalizedRepository)) {
    throw new TypeError('repository must use owner/name form')
  }

  const expectedExecutableName = 'zhi-xing-windows-x64-portable-v' + normalizedVersion + '.exe'
  const expectedZipName = 'zhi-xing-windows-x64-portable-v' + normalizedVersion + '.zip'
  if (basename(requireString(executableName, 'executableName')) !== expectedExecutableName) {
    throw new TypeError('executableName must be ' + expectedExecutableName)
  }
  if (basename(requireString(zipName, 'zipName')) !== expectedZipName) {
    throw new TypeError('zipName must be ' + expectedZipName)
  }

  const executableHash = requireSha256(executableSha256, 'executableSha256')
  const archiveHash = requireSha256(zipSha256, 'zipSha256')
  const buildTimestamp = new Date(requireString(builtAtUtc, 'builtAtUtc'))
  if (!Number.isFinite(buildTimestamp.getTime())) {
    throw new TypeError('builtAtUtc must be a valid timestamp')
  }

  const releaseBaseUrl = 'https://github.com/' + normalizedRepository + '/releases/download/' + normalizedTag
  const releaseUrl = 'https://github.com/' + normalizedRepository + '/releases/tag/' + normalizedTag
  const manifestSignatureName = 'latest.json.minisig'

  const asset = (fileName, sha256) => ({
    file_name: fileName,
    download_url: releaseBaseUrl + '/' + fileName,
    sha256,
    signature_file: fileName + '.minisig',
    signature_url: releaseBaseUrl + '/' + fileName + '.minisig',
  })

  return {
    manifest_version: 1,
    product: 'zhi-xing',
    version: normalizedVersion,
    release_tag: normalizedTag,
    release_channel: 'stable',
    platform: 'windows-x64',
    architecture: 'x86_64',
    package_type: 'portable',
    built_at_utc: buildTimestamp.toISOString(),
    minimum_windows: 'Windows 10 22H2 x64 or Windows 11 x64',
    webview_runtime: 'Microsoft Edge WebView2 Evergreen Runtime (required; not bundled)',
    assets: {
      executable: asset(expectedExecutableName, executableHash),
      portable_zip: asset(expectedZipName, archiveHash),
    },
    manifest_signature: {
      algorithm: 'minisign-ed25519',
      file_name: manifestSignatureName,
      download_url: releaseBaseUrl + '/' + manifestSignatureName,
    },
    release_notes_url: releaseUrl,
  }
}

async function sha256File(filePath) {
  const contents = await readFile(filePath)
  return createHash('sha256').update(contents).digest('hex')
}

function getArgument(name) {
  const index = process.argv.indexOf(name)
  if (index < 0 || !process.argv[index + 1]) {
    throw new Error('Missing required argument: ' + name)
  }
  return process.argv[index + 1]
}

async function main() {
  const version = getArgument('--version')
  const tag = getArgument('--tag')
  const repository = getArgument('--repository')
  const executablePath = getArgument('--exe')
  const zipPath = getArgument('--zip')
  const outputPath = getArgument('--output')

  const manifest = buildPortableUpdateManifest({
    version,
    tag,
    repository,
    executableName: basename(executablePath),
    executableSha256: await sha256File(executablePath),
    zipName: basename(zipPath),
    zipSha256: await sha256File(zipPath),
    builtAtUtc: new Date().toISOString(),
  })

  await writeFile(outputPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  process.stdout.write('Generated signed-release manifest: ' + outputPath + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
    process.exitCode = 1
  })
}

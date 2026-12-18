import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const HUGO_VERSION = '0.155.3'
export const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const RELEASES = {
  'win32-x64': {
    url: `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}/hugo_${HUGO_VERSION}_windows-amd64.zip`,
    sha256: '0cb3b395a506d6f5d7f934c11cd292f42f39c7a0fd7568fd366f0eef74539b40',
    bin: 'hugo.exe',
    archive: 'zip',
  },
  'win32-arm64': {
    url: `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}/hugo_${HUGO_VERSION}_windows-arm64.zip`,
    sha256: '9cba3b9ed7a95bf4ca022e3b94933dad323b22eda2f4ac4c5eb19450d43bc67a',
    bin: 'hugo.exe',
    archive: 'zip',
  },
  'linux-x64': {
    url: `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}/hugo_${HUGO_VERSION}_linux-amd64.tar.gz`,
    sha256: '6c280fb8aae09b0dea9a83dbb6c3429bf7fd683839b454bd00c4e21f60440c45',
    bin: 'hugo',
    archive: 'tar.gz',
  },
  'linux-arm64': {
    url: `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}/hugo_${HUGO_VERSION}_linux-arm64.tar.gz`,
    sha256: '0af0dd7a96dc4ebb00b4535cea4b5dd9f044333bf702cfb7deac08c879bc7211',
    bin: 'hugo',
    archive: 'tar.gz',
  },
}

export function getCacheToolsDir() {
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
    : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'))
  return path.join(base, 'hugo-antora-docs', HUGO_VERSION)
}

function whichBinary(name, pathEntries) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const dir of pathEntries) {
    if (!dir) continue
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext)
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate
      }
    }
  }
  return null
}

export function writeAsciidoctorShims(targetDir) {
  fs.mkdirSync(targetDir, { recursive: true })
  const cliScript = path.join(PKG_ROOT, 'tools', 'asciidoctor-cli.mjs')
  const batPath = path.join(targetDir, 'asciidoctor.bat')
  const shPath = path.join(targetDir, 'asciidoctor')
  const batBody = `@echo off\r\nnode "${cliScript}" %*\r\n`
  const shBody = `#!/bin/sh\nexec node "${cliScript}" "$@"\n`
  if (!fs.existsSync(batPath) || fs.readFileSync(batPath, 'utf8') !== batBody) {
    fs.writeFileSync(batPath, batBody, 'utf8')
  }
  if (!fs.existsSync(shPath) || fs.readFileSync(shPath, 'utf8') !== shBody) {
    fs.writeFileSync(shPath, shBody, { encoding: 'utf8', mode: 0o755 })
  }
  if (process.platform !== 'win32') {
    fs.chmodSync(shPath, 0o755)
  }
}

export function buildToolEnv(projectRoot) {
  const localTools = path.join(projectRoot, '.tools')
  const pkgTools = path.join(PKG_ROOT, '.tools')
  const cacheTools = getCacheToolsDir()
  writeAsciidoctorShims(localTools)

  const sep = path.delimiter
  const searchDirs = [
    localTools,
    pkgTools,
    cacheTools,
    ...(process.env.PATH || '').split(sep),
  ]
  return {
    ...process.env,
    PATH: [...new Set(searchDirs.filter(Boolean))].join(sep),
    _searchDirs: searchDirs,
  }
}

export async function ensureHugo(projectRoot, { quiet = false } = {}) {
  const env = buildToolEnv(projectRoot)
  const existing = whichBinary('hugo', env._searchDirs)
  if (existing) return existing

  const key = `${process.platform}-${process.arch}`
  const spec = RELEASES[key]
  if (!spec) {
    throw new Error(
      `Automatic Hugo download is unavailable on ${key}. Install Hugo ${HUGO_VERSION} (e.g. "brew install hugo" on macOS) and ensure "hugo" is on PATH.`
    )
  }

  const destDir = fs.existsSync(path.join(projectRoot, '.tools'))
    ? path.join(projectRoot, '.tools')
    : getCacheToolsDir()
  fs.mkdirSync(destDir, { recursive: true })
  const destBin = path.join(destDir, spec.bin)
  if (fs.existsSync(destBin)) return destBin

  if (!quiet) console.log(`Downloading Hugo ${HUGO_VERSION} (${key})...`)
  const response = await fetch(spec.url)
  if (!response.ok) {
    throw new Error(`Failed to download Hugo ${HUGO_VERSION}: HTTP ${response.status}`)
  }
  const data = Buffer.from(await response.arrayBuffer())
  const actualHash = createHash('sha256').update(data).digest('hex')
  if (actualHash !== spec.sha256) {
    throw new Error(`Hugo checksum verification failed for ${spec.url}`)
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-dl-'))
  try {
    const archivePath = path.join(tmpDir, path.basename(spec.url))
    fs.writeFileSync(archivePath, data)
    if (spec.archive === 'zip') {
      const ps = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${archivePath}' -DestinationPath '${tmpDir}' -Force`],
        { stdio: 'pipe' }
      )
      if (ps.status !== 0) throw new Error(`Failed to extract Hugo zip: ${ps.stderr?.toString()}`)
    } else {
      const tar = spawnSync('tar', ['-xzf', archivePath, '-C', tmpDir], { stdio: 'pipe' })
      if (tar.status !== 0) throw new Error(`Failed to extract Hugo tarball: ${tar.stderr?.toString()}`)
    }
    const extracted = path.join(tmpDir, spec.bin)
    if (!fs.existsSync(extracted)) {
      throw new Error(`Expected ${spec.bin} inside downloaded archive.`)
    }
    fs.copyFileSync(extracted, destBin)
    if (process.platform !== 'win32') fs.chmodSync(destBin, 0o755)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
  return destBin
}

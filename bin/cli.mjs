#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSiteConfig, prepareWorkspace } from '../tools/antora-prepare.mjs'
import { buildToolEnv, ensureHugo, PKG_ROOT, writeAsciidoctorShims } from './hugo-installer.mjs'

function findManifest(dir) {
  for (const name of ['component.yml', 'antora.yml']) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

function usage() {
  console.log(`Usage: docs-cli <command> [options]

Commands:
  init [dir]                 Create a new modular AsciiDoc docs project
  setup                      Install pinned Hugo binary & local Asciidoctor shims
  doctor                     Verify Hugo, Node.js, Asciidoctor.js, and project config
  preview                    Start live preview server with auto-reload
  check [--base-url URL]     Build & validate links, anchors, assets, and index.json
  build [--base-url URL] [--destination dir]
                             Build & validate production output safely
  new <comp/ver/mod/page> "Title"
                             Create a new page and register it in nav.adoc
  new-component <slug> "Title"
                             Create a new component with component.yml and nav.adoc
  new-version <comp> <ver> [--from-version v1] [--notice "..."]
                             Create or clone a component version
`)
}

function parseFlags(args) {
  const positional = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--base-url') flags.baseUrl = args[++i]
    else if (arg === '--destination') flags.destination = args[++i]
    else if (arg === '--from-version') flags.fromVersion = args[++i]
    else if (arg === '--notice') flags.notice = args[++i]
    else if (arg === '-h' || arg === '--help') flags.help = true
    else positional.push(arg)
  }
  return { positional, flags }
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
}

function scanHtml(html) {
  const ids = new Set()
  const duplicates = new Set()
  const links = []
  const attrRx = /\b(id|name|href|src|data-index)=(?:"([^"]*)"|'([^']*)')/gi
  const tagRx = /<([a-zA-Z0-9:-]+)(\s[^>]*?)?>/g
  let m
  while ((m = tagRx.exec(html)) !== null) {
    const tag = m[1].toLowerCase()
    const attrsStr = m[2] || ''
    let a
    attrRx.lastIndex = 0
    const tagAnchors = []
    while ((a = attrRx.exec(attrsStr)) !== null) {
      const key = a[1].toLowerCase()
      const val = decodeEntities(a[2] ?? a[3] ?? '')
      if (key === 'id' || (key === 'name' && tag === 'a')) {
        if (val) tagAnchors.push(val)
      } else if (val && (key === 'href' || key === 'src' || key === 'data-index')) {
        links.push(val)
      }
    }
    for (const anchor of new Set(tagAnchors)) {
      if (ids.has(anchor)) duplicates.add(anchor)
      ids.add(anchor)
    }
  }
  return { ids, duplicates: [...duplicates].sort(), links }
}

export function checkBuiltSite(outputDir, baseUrl) {
  const root = path.resolve(outputDir)
  const base = new URL(baseUrl)
  const prefix = decodeURIComponent(base.pathname).replace(/\/+$/, '') + '/'
  const htmlFiles = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.html')) htmlFiles.push(full)
    }
  }
  walk(root)
  htmlFiles.sort()
  if (!htmlFiles.includes(path.join(root, 'index.html'))) {
    return ['The build did not generate a home page.']
  }

  const pages = new Map()
  for (const f of htmlFiles) {
    pages.set(f, scanHtml(fs.readFileSync(f, 'utf8')))
  }

  const errors = []
  for (const [filePath, page] of pages.entries()) {
    const rel = path.relative(root, filePath).split(path.sep).join('/')
    const pageUrl = new URL(
      filePath.endsWith('index.html') ? rel.slice(0, -'index.html'.length) : rel,
      baseUrl
    )
    for (const dup of page.duplicates) {
      errors.push(`${rel}: duplicate ID '${dup}'`)
    }
    for (const link of page.links) {
      let target
      try {
        target = new URL(link, pageUrl)
      } catch {
        continue
      }
      if (target.protocol !== base.protocol || target.host !== base.host) continue
      const urlPath = decodeURIComponent(target.pathname)
      if (!urlPath.startsWith(prefix)) {
        errors.push(`${rel}: outside the published site: ${link}`)
        continue
      }
      let dest = path.resolve(root, urlPath.slice(prefix.length))
      if (fs.existsSync(dest) && fs.statSync(dest).isDirectory()) {
        dest = path.join(dest, 'index.html')
      }
      if (!dest.startsWith(root) || !fs.existsSync(dest) || !fs.statSync(dest).isFile()) {
        errors.push(`${rel}: missing destination: ${link}`)
      } else if (target.hash && pages.has(dest)) {
        const frag = decodeURIComponent(target.hash.slice(1))
        if (!pages.get(dest).ids.has(frag)) {
          errors.push(`${rel}: missing anchor: ${link}`)
        }
      }
    }
  }

  const indexPath = path.join(root, 'index.json')
  if (fs.existsSync(indexPath)) {
    const items = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
    for (const item of items) {
      const resolvedItemUrl = new URL(item.url, baseUrl)
      const p = decodeURIComponent(resolvedItemUrl.pathname)
      const dest = path.resolve(root, p.slice(prefix.length), 'index.html')
      if (!p.startsWith(prefix) || !pages.has(dest)) {
        errors.push(`index.json: missing search result page: ${item.url}`)
      } else {
        for (const h of item.headings || []) {
          if (!pages.get(dest).ids.has(decodeURIComponent(h.id))) {
            errors.push(`index.json: missing search result anchor: ${item.url}#${h.id}`)
          }
        }
      }
    }
  }
  return errors
}

async function runHugoBuild(projectRoot, destination, baseUrl) {
  const hugoBin = await ensureHugo(projectRoot)
  const env = buildToolEnv(projectRoot)
  const stage = fs.mkdtempSync(path.join(projectRoot, '.hugo-stage-'))
  try {
    const cfg = prepareWorkspace(projectRoot, stage, { baseUrl })
    const res = spawnSync(
      hugoBin,
      ['build', '--config', cfg, '--panicOnWarning', '--baseURL', baseUrl, '--destination', destination],
      { cwd: projectRoot, env, stdio: 'inherit' }
    )
    if (res.status !== 0) {
      process.exit(res.status || 1)
    }
    const errors = checkBuiltSite(destination, baseUrl)
    if (errors.length > 0) {
      console.error(errors.join('\n'))
      process.exit(1)
    }
    console.log('Local links, assets, and anchors checked.')
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

function validateBaseUrl(base) {
  let u
  try {
    u = new URL(base)
  } catch {
    throw new Error('Set site.url in site.yml to a complete URL ending in /.')
  }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.search || u.hash || !u.pathname.endsWith('/')) {
    throw new Error('Set site.url in site.yml to a complete URL ending in /.')
  }
  return u
}

function cmdInit(targetDir) {
  const dir = path.resolve(process.cwd(), targetDir || '.')
  if (fs.existsSync(path.join(dir, 'site.yml'))) {
    throw new Error(`site.yml already exists in ${dir}`)
  }
  fs.mkdirSync(dir, { recursive: true })
  const name = path.basename(dir).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'my-docs'
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name,
      private: true,
      scripts: {
        setup: 'hugo-antora-docs setup',
        preview: 'hugo-antora-docs preview',
        check: 'hugo-antora-docs check',
        build: 'hugo-antora-docs build',
      },
      dependencies: {
        'hugo-antora-docs': `github:adarshbm32/Hugo-Antora-Asciidoc-Proj`,
      },
    }, null, 2) + '\n',
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'site.yml'),
    `site:\n  title: ${name}\n  url: https://example.org/\n  tagline: Modular AsciiDoc documentation.\n  feedback: true\n\ncontent:\n  sources:\n    - path: content\n`,
    'utf8'
  )
  const modDir = path.join(dir, 'content', 'docs', 'v1', 'modules', 'start')
  fs.mkdirSync(path.join(modDir, 'pages'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, '.asciidoctorconfig'),
    `:experimental:\n:icons: font\n:stem: latexmath\n:sectanchors:\n:imagesdir: {asciidoctorconfigdir}/static/files\n`,
    'utf8'
  )
  fs.writeFileSync(
    path.join(modDir, '.asciidoctorconfig'),
    `:experimental:\n:icons: font\n:stem: latexmath\n:sectanchors:\n:imagesdir: {asciidoctorconfigdir}/images\n:partialsdir: {asciidoctorconfigdir}/partials\n:examplesdir: {asciidoctorconfigdir}/examples\n:attachmentsdir: {asciidoctorconfigdir}/attachments\n`,
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'content', 'docs', 'v1', 'component.yml'),
    `name: docs\ntitle: Documentation\nversion: "1"\ndisplay_version: Version 1\nnav:\n  - modules/start/nav.adoc\n`,
    'utf8'
  )
  fs.writeFileSync(path.join(modDir, 'nav.adoc'), `.Get started\n* xref:welcome.adoc[]\n`, 'utf8')
  fs.writeFileSync(
    path.join(modDir, 'pages', 'welcome.adoc'),
    `= Welcome\n:page-description: First page in your documentation site.\n\n== Overview\n\nEdit \`content/docs/v1/modules/start/pages/welcome.adoc\` and run \`npx hugo-antora-docs preview\`.\n`,
    'utf8'
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.hugo/\n/.hugo-*/\n/public/\n/.tools/\n/node_modules/\n', 'utf8')
  console.log(`Initialized docs site in ${dir}\nNext:\n  cd ${targetDir || '.'}\n  npx hugo-antora-docs preview`)
}

function cmdNewPage(projectRoot, relPath, title) {
  if (!relPath || !title) {
    throw new Error('Usage: hugo-antora-docs new <component/version/module/page> "Page title"')
  }
  const clean = relPath.replace(/^\/+/, '').replace(/\\/g, '/').replace(/[.]adoc$/, '')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length < 4 || parts.some((p) => !/^[a-z0-9_-]+$/.test(p))) {
    throw new Error('Use <component>/<version>/<module>/<page> with lowercase letters, numbers, and hyphens.')
  }
  const [comp, ver, mod, ...rest] = parts
  const verDir = path.join(projectRoot, 'content', comp, ver)
  const manifestFile = findManifest(verDir)
  if (!manifestFile) {
    throw new Error(`Missing component.yml in ${verDir}. Run new-component first.`)
  }
  const modDir = path.join(verDir, 'modules', mod)
  const target = path.join(modDir, 'pages', ...rest.slice(0, -1), `${rest[rest.length - 1]}.adoc`)
  if (fs.existsSync(target)) throw new Error(`Page already exists: ${target}`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(
    target,
    `= ${title}\n:page-description: Summarize what readers can do on this page.\n\n== Overview\n\nAdd your documentation content here.\n`,
    'utf8'
  )
  const navFile = path.join(modDir, 'nav.adoc')
  if (!fs.existsSync(navFile)) {
    fs.writeFileSync(navFile, `.${mod.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}\n`, 'utf8')
  }
  const pageRef = `${rest.join('/')}.adoc`
  const navText = fs.readFileSync(navFile, 'utf8')
  if (!navText.includes(`xref:${pageRef}[`)) {
    fs.writeFileSync(navFile, `${navText.trimEnd()}\n* xref:${pageRef}[]\n`, 'utf8')
  }
  let manifestText = fs.readFileSync(manifestFile, 'utf8')
  const navRel = `modules/${mod}/nav.adoc`
  if (!manifestText.includes(navRel)) {
    manifestText = manifestText.includes('\nnav:')
      ? `${manifestText.trimEnd()}\n  - ${navRel}\n`
      : `${manifestText.trimEnd()}\nnav:\n  - ${navRel}\n`
    fs.writeFileSync(manifestFile, manifestText, 'utf8')
  }
  console.log(`Created ${path.relative(projectRoot, target)}`)
}

function cmdNewComponent(projectRoot, slug, title) {
  if (!slug || !title) {
    throw new Error('Usage: hugo-antora-docs new-component <slug> "Component title"')
  }
  const clean = slug.replace(/^\/+/, '').toLowerCase()
  if (!/^[a-z0-9-]+$/.test(clean)) {
    throw new Error('Component slug must use lowercase letters, numbers, and hyphens.')
  }
  const compDir = path.join(projectRoot, 'content', clean)
  if (fs.existsSync(compDir)) throw new Error(`Component already exists: ${compDir}`)
  const modDir = path.join(compDir, 'v1', 'modules', 'overview')
  fs.mkdirSync(path.join(modDir, 'pages'), { recursive: true })
  fs.writeFileSync(
    path.join(modDir, '.asciidoctorconfig'),
    `:experimental:\n:icons: font\n:stem: latexmath\n:sectanchors:\n:imagesdir: {asciidoctorconfigdir}/images\n:partialsdir: {asciidoctorconfigdir}/partials\n:examplesdir: {asciidoctorconfigdir}/examples\n:attachmentsdir: {asciidoctorconfigdir}/attachments\n`,
    'utf8'
  )
  fs.writeFileSync(
    path.join(compDir, 'v1', 'component.yml'),
    `name: ${clean}\ntitle: ${title}\ndescription: Documentation for ${title}.\nversion: "1"\ndisplay_version: Version 1\nnav:\n  - modules/overview/nav.adoc\n`,
    'utf8'
  )
  fs.writeFileSync(path.join(modDir, 'nav.adoc'), `.Overview\n* xref:getting-started.adoc[]\n`, 'utf8')
  fs.writeFileSync(
    path.join(modDir, 'pages', 'getting-started.adoc'),
    `= Get started with ${title}\n:page-description: Learn how to set up and use ${title}.\n\n== Prerequisites\n\n* Item one\n\n== Next steps\n\nAdd your first procedure here.\n`,
    'utf8'
  )
  console.log(`Created component ${path.relative(projectRoot, compDir)}`)
}

function cmdNewVersion(projectRoot, component, version, { fromVersion, notice } = {}) {
  if (!component || !version) {
    throw new Error('Usage: hugo-antora-docs new-version <component> <version-slug> [--from-version v1]')
  }
  const compDir = path.join(projectRoot, 'content', component.replace(/^\/+/, ''))
  if (!fs.existsSync(compDir)) throw new Error(`Component does not exist: ${compDir}`)
  const verClean = version.replace(/^\/+/, '')
  const target = path.join(compDir, verClean)
  if (fs.existsSync(target)) throw new Error(`Version already exists: ${target}`)
  const verNum = verClean.replace(/^v/i, '') || verClean
  const displayVer = `Version ${verNum}`

  if (fromVersion) {
    const prior = path.join(compDir, fromVersion.replace(/^\/+/, ''))
    if (!fs.existsSync(prior)) throw new Error(`Source version does not exist: ${prior}`)
    fs.cpSync(prior, target, { recursive: true })
    const compManifest = findManifest(target)
    if (compManifest) {
      let yml = fs.readFileSync(compManifest, 'utf8')
      yml = yml.replace(/^version:.*$/m, `version: "${verNum}"`)
      yml = yml.replace(/^display_version:.*$/m, `display_version: ${displayVer}`)
      yml = yml.replace(/^release_notice:.*\r?\n?/m, '')
      fs.writeFileSync(compManifest, yml, 'utf8')
      if (notice) {
        const priorManifest = findManifest(prior)
        if (priorManifest) {
          let pYml = fs.readFileSync(priorManifest, 'utf8')
          if (!pYml.includes('release_notice:')) {
            pYml = `${pYml.trimEnd()}\nrelease_notice: ${notice}\n`
            fs.writeFileSync(priorManifest, pYml, 'utf8')
          }
        }
      }
    }
  } else {
    const modDir = path.join(target, 'modules', 'overview')
    fs.mkdirSync(path.join(modDir, 'pages'), { recursive: true })
    fs.writeFileSync(path.join(modDir, 'nav.adoc'), `.Overview\n`, 'utf8')
    fs.writeFileSync(
      path.join(target, 'component.yml'),
      `name: ${path.basename(compDir)}\ntitle: ${path.basename(compDir).replace(/-/g, ' ')}\nversion: "${verNum}"\ndisplay_version: ${displayVer}\nnav:\n  - modules/overview/nav.adoc\n`,
      'utf8'
    )
  }
  console.log(`Created version ${path.relative(projectRoot, target)}`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const { positional, flags } = parseFlags(rest)
  if (!command || command === 'help' || flags.help) {
    usage()
    return
  }

  const projectRoot = process.cwd()
  if (command === 'init') {
    cmdInit(positional[0])
    return
  }
  if (command === 'setup') {
    const hugoPath = await ensureHugo(projectRoot)
    writeAsciidoctorShims(path.join(projectRoot, '.tools'))
    console.log(`Hugo ready: ${hugoPath}`)
    console.log('Setup complete.')
    return
  }
  if (command === 'doctor') {
    const hugoPath = await ensureHugo(projectRoot, { quiet: true })
    const env = buildToolEnv(projectRoot)
    const hugoOut = spawnSync(hugoPath, ['version'], { env, encoding: 'utf8' })
    const adocOut = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/c', path.join(projectRoot, '.tools', 'asciidoctor.bat'), '--version'], { env, encoding: 'utf8' })
      : spawnSync(path.join(projectRoot, '.tools', 'asciidoctor'), ['--version'], { env, encoding: 'utf8' })
    console.log(`hugo: ${hugoOut.stdout.trim().splitlines?.()[0] || hugoOut.stdout.trim().split(/\r?\n/)[0]}`)
    console.log(`node: ${process.version}`)
    console.log(`asciidoctor: ${adocOut.stdout.trim().split(/\r?\n/)[0]}`)
    if (!fs.existsSync(path.join(projectRoot, 'site.yml')) && !fs.existsSync(path.join(projectRoot, 'hugo.toml'))) {
      throw new Error('Missing site.yml or hugo.toml in project root.')
    }
    if (!fs.existsSync(path.join(projectRoot, 'content'))) {
      throw new Error('Missing content/ directory in project root.')
    }
    console.log('Environment check passed.')
    return
  }
  if (command === 'new') {
    cmdNewPage(projectRoot, positional[0], positional[1])
    return
  }
  if (command === 'new-component') {
    cmdNewComponent(projectRoot, positional[0], positional[1])
    return
  }
  if (command === 'new-version') {
    cmdNewVersion(projectRoot, positional[0], positional[1], flags)
    return
  }
  if (command === 'preview') {
    const hugoBin = await ensureHugo(projectRoot)
    const env = buildToolEnv(projectRoot)
    const stage = path.join(projectRoot, '.hugo')
    const cfg = prepareWorkspace(projectRoot, stage)
    const watcher = spawn(
      process.execPath,
      [path.join(PKG_ROOT, 'tools', 'antora-prepare.mjs'), '--source', projectRoot, '--stage', stage, '--watch'],
      { cwd: projectRoot, env, stdio: 'inherit' }
    )
    const server = spawn(
      hugoBin,
      ['server', '--config', cfg, '--buildDrafts', '--disableFastRender', '--renderToMemory', '--noHTTPCache'],
      { cwd: projectRoot, env, stdio: 'inherit' }
    )
    const stopAll = () => {
      if (!watcher.killed) watcher.kill()
      if (!server.killed) server.kill()
    }
    process.on('SIGINT', stopAll)
    process.on('SIGTERM', stopAll)
    server.on('exit', (code) => {
      if (!watcher.killed) watcher.kill()
      process.exit(code ?? 0)
    })
    return
  }
  if (command === 'check' || command === 'build') {
    const cfgSite = loadSiteConfig(projectRoot, flags.baseUrl || null)
    const urlObj = validateBaseUrl(cfgSite.baseURL)
    if (command === 'check') {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-check-'))
      try {
        await runHugoBuild(projectRoot, tmp, cfgSite.baseURL)
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
      }
      return
    }
    if (urlObj.hostname === 'example.org') {
      throw new Error('Set site.url in site.yml to the live address where the site will be hosted.')
    }
    const output = path.resolve(projectRoot, flags.destination || 'public')
    const lock = path.join(projectRoot, '.publish.lock')
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' })
    try {
      const work = fs.mkdtempSync(path.join(projectRoot, '.publish-'))
      const staging = path.join(work, 'site')
      const previous = path.join(projectRoot, `${path.basename(work)}-previous`)
      try {
        await runHugoBuild(projectRoot, staging, cfgSite.baseURL)
        if (fs.existsSync(output)) {
          fs.renameSync(output, previous)
        }
        try {
          fs.renameSync(staging, output)
        } catch (err) {
          if (fs.existsSync(previous)) fs.renameSync(previous, output)
          throw err
        }
        if (fs.existsSync(previous)) fs.rmSync(previous, { recursive: true, force: true })
      } finally {
        fs.rmSync(work, { recursive: true, force: true })
      }
      if (!flags.destination) {
        console.log('Upload the contents of public/ to your static web host.')
      }
    } finally {
      if (fs.existsSync(lock)) fs.unlinkSync(lock)
    }
    return
  }

  usage()
  process.exit(1)
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message || err)
    process.exit(1)
  })
}

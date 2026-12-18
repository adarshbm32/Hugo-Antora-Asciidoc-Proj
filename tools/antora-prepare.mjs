import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as yaml from 'js-yaml'
import { parse as parseToml } from 'smol-toml'

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function toPosix(p) {
  return p.split(path.sep).join('/')
}

function writeIfChanged(filePath, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
  if (fs.existsSync(filePath)) {
    const prev = fs.readFileSync(filePath)
    if (Buffer.compare(prev, buf) === 0) return false
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, buf)
  return true
}

function copyTree(srcDir, dstDir, writtenSet) {
  if (!fs.existsSync(srcDir)) return
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const src = path.join(srcDir, entry.name)
    const dst = path.join(dstDir, entry.name)
    if (entry.isDirectory()) {
      copyTree(src, dst, writtenSet)
    } else if (entry.isFile()) {
      const rel = toPosix(dst)
      writtenSet.add(rel)
      writeIfChanged(dst, fs.readFileSync(src))
    }
  }
}

function pruneStale(dir, validFiles) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      pruneStale(full, validFiles)
      if (fs.readdirSync(full).length === 0) fs.rmdirSync(full)
    } else if (!validFiles.has(toPosix(full))) {
      fs.unlinkSync(full)
    }
  }
}

function loadProfilingRules(yml, rootDir) {
  const rules = { exclude: {}, include: {}, flag: {} }
  const addRule = (kind, axis, val, flagLabel = '') => {
    const a = String(axis || '').toLowerCase()
    const v = String(val || '').toLowerCase()
    if (!a || !v) return
    if (kind === 'flag') {
      rules.flag[a] ??= {}
      rules.flag[a][v] = flagLabel || `${a}: ${val}`
    } else if (kind === 'exclude' || kind === 'include') {
      rules[kind][a] ??= []
      if (!rules[kind][a].includes(v)) rules[kind][a].push(v)
    }
  }

  const pCfg = yml.profiling || {}
  for (const kind of ['exclude', 'include']) {
    if (pCfg[kind] && typeof pCfg[kind] === 'object') {
      for (const [axis, vals] of Object.entries(pCfg[kind])) {
        for (const v of Array.isArray(vals) ? vals : [vals]) addRule(kind, axis, v)
      }
    }
  }
  if (pCfg.flag && typeof pCfg.flag === 'object') {
    for (const [axis, mapping] of Object.entries(pCfg.flag)) {
      if (mapping && typeof mapping === 'object') {
        for (const [val, label] of Object.entries(mapping)) addRule('flag', axis, val, String(label))
      }
    }
  }

  const ditavalRel = yml.ditaval || pCfg.ditaval
  if (ditavalRel) {
    const abs = path.resolve(rootDir, ditavalRel)
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing ditaval file: ${ditavalRel}`)
    }
    const raw = fs.readFileSync(abs, 'utf8')
    if (abs.endsWith('.yml') || abs.endsWith('.yaml')) {
      const sub = yaml.load(raw) || {}
      for (const kind of ['exclude', 'include']) {
        for (const [axis, vals] of Object.entries(sub[kind] || {})) {
          for (const v of Array.isArray(vals) ? vals : [vals]) addRule(kind, axis, v)
        }
      }
      for (const [axis, mapping] of Object.entries(sub.flag || {})) {
        for (const [val, label] of Object.entries(mapping || {})) addRule('flag', axis, val, String(label))
      }
    } else {
      // Parse OASIS XML .ditaval <prop att="..." val="..." action="exclude|include|flag"/>
      const propRx = /<prop\b([^>]*?)\/?>/gi
      let m
      while ((m = propRx.exec(raw)) !== null) {
        const attrsStr = m[1]
        const getA = (k) => attrsStr.match(new RegExp(`\\b${k}=["']([^"']*)["']`, 'i'))?.[1] || ''
        const att = getA('att')
        const val = getA('val')
        const action = getA('action').toLowerCase()
        if (att && val && action) addRule(action, att, val)
      }
    }
  }
  return rules
}

export function loadSiteConfig(rootDir, baseUrlOverride = null) {
  const siteYmlPath = path.join(rootDir, 'site.yml')
  const hugoTomlPath = path.join(rootDir, 'hugo.toml')
  let yml = {}
  let toml = {}
  if (fs.existsSync(siteYmlPath)) {
    yml = yaml.load(fs.readFileSync(siteYmlPath, 'utf8')) || {}
  }
  if (fs.existsSync(hugoTomlPath)) {
    toml = parseToml(fs.readFileSync(hugoTomlPath, 'utf8')) || {}
  }

  const ymlSite = yml.site || {}
  const tomlParams = toml.params || {}
  const baseURL = baseUrlOverride || ymlSite.url || toml.baseURL || 'https://example.org/'
  const title = ymlSite.title || toml.title || 'Documentation'
  const params = {
    tagline: ymlSite.tagline ?? tomlParams.tagline ?? '',
    copyright: ymlSite.copyright ?? tomlParams.copyright ?? '',
    editBaseURL: ymlSite.edit_url ?? tomlParams.editBaseURL ?? '',
    feedbackEnabled: ymlSite.feedback ?? tomlParams.feedbackEnabled ?? true,
  }

  const sources = []
  const rawSources = yml.content?.sources
  if (Array.isArray(rawSources) && rawSources.length > 0) {
    for (const s of rawSources) {
      if (typeof s === 'string') {
        sources.push({ source: s, target: 'content' })
      } else if (s && typeof s === 'object' && s.path) {
        sources.push({ source: s.path, target: s.mount || 'content' })
      }
    }
  }
  const mounts = toml.module?.mounts
  if (Array.isArray(mounts)) {
    for (const m of mounts) {
      if (m.source && m.target) {
        sources.push({ source: m.source, target: m.target })
      }
    }
  }
  if (sources.length === 0) {
    sources.push({ source: 'content', target: 'content' })
  }

  let detectedTheme = ymlSite.theme || toml.theme || null
  if (!detectedTheme && !fs.existsSync(path.join(rootDir, 'layouts')) && fs.existsSync(path.join(rootDir, 'themes', 'modular-asciidoc-docs', 'theme.toml'))) {
    detectedTheme = 'modular-asciidoc-docs'
  }
  return {
    baseURL,
    languageCode: ymlSite.language || toml.languageCode || 'en',
    title,
    theme: detectedTheme,
    themesDir: toml.themesDir || null,
    params,
    sources,
    asciidocAttributes: yml.asciidoc?.attributes || {},
    keys: yml.keys || {},
    glossary: yml.glossary || {},
    reltable: Array.isArray(yml.reltable) ? yml.reltable : [],
    profiling: loadProfilingRules(yml, rootDir),
  }
}

function parseAsciiDocPage(rawText, fallbackTitle, isMarkdown = false) {
  const norm = rawText.replace(/\r\n/g, '\n')
  if (norm.startsWith('---\n')) {
    const end = norm.indexOf('\n---\n', 4)
    if (end !== -1) {
      const fm = yaml.load(norm.slice(4, end)) || {}
      const body = norm.slice(end + 5)
      return { frontMatter: fm, body, hadFrontMatter: true }
    }
  }

  const lines = norm.split('\n')
  let idx = 0
  while (idx < lines.length && lines[idx].trim() === '') idx++

  if (isMarkdown) {
    let title = fallbackTitle
    if (idx < lines.length && /^#\s+/.test(lines[idx])) {
      title = lines[idx].replace(/^#\s+/, '').trim()
      idx++
      while (idx < lines.length && lines[idx].trim() === '') idx++
    }
    return { frontMatter: { title }, body: lines.slice(idx).join('\n'), hadFrontMatter: false }
  }

  let title = fallbackTitle
  const attrs = {}
  if (idx < lines.length && /^=\s+/.test(lines[idx])) {
    title = lines[idx].replace(/^=\s+/, '').trim()
    idx++
    while (idx < lines.length) {
      const line = lines[idx]
      const m = line.match(/^:([A-Za-z0-9_-]+):\s*(.*)$/)
      if (m) {
        attrs[m[1]] = m[2].trim()
        idx++
      } else if (line.trim() === '' || line.startsWith('//')) {
        if (line.trim() === '') {
          idx++
          break
        }
        idx++
      } else {
        break
      }
    }
  }

  const bodyLines = lines.slice(idx)
  const fm = { title }
  let desc = attrs['page-description'] || attrs['page-shortdesc'] || attrs.description
  if (!desc) {
    const shortMatch = bodyLines.join('\n').match(/\[\.shortdesc\]\n([^\n]+(?:\n[^\n\[=].*)*)/)
    if (shortMatch) {
      desc = shortMatch[1].replace(/\n+/g, ' ').replace(/[*_`]/g, '').trim()
    }
  }
  if (desc) fm.description = desc
  if (attrs['page-topic-type']) fm.topicType = attrs['page-topic-type'].toLowerCase()
  const condProfile = {}
  for (const axis of ['audience', 'platform', 'product', 'edition', 'otherprops']) {
    const v = attrs[`page-${axis}`]
    if (v) condProfile[axis] = v.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)
  }
  if (Object.keys(condProfile).length > 0) fm._profile = condProfile
  if (attrs.navtitle) fm.linkTitle = attrs.navtitle
  if (attrs['page-aliases']) {
    fm.aliases = attrs['page-aliases'].split(',').map((s) => s.trim()).filter(Boolean)
  }
  if (attrs['page-layout']) fm.layout = attrs['page-layout']
  if (attrs['page-utility'] === 'true' || attrs['page-utility'] === '') fm.utility = true
  if (attrs['page-draft'] === 'true' || attrs.draft === 'true') fm.draft = true
  if (attrs['page-weight'] && !Number.isNaN(Number(attrs['page-weight']))) {
    fm.weight = Number(attrs['page-weight'])
  }

  return { frontMatter: fm, body: bodyLines.join('\n'), hadFrontMatter: false }
}

function renderFrontMatter(fm) {
  return `---\n${yaml.dump(fm, { lineWidth: -1 }).trim()}\n---\n`
}

function versionSortKey(verStr, explicitWeight) {
  if (typeof explicitWeight === 'number') return explicitWeight
  const clean = String(verStr || '').replace(/^v/i, '')
  const parts = clean.split('.').map((n) => parseInt(n, 10))
  if (parts.length > 0 && parts.every((n) => !Number.isNaN(n))) {
    const major = parts[0] || 0
    const minor = parts[1] || 0
    return Math.max(1, 1000 - (major * 20 + minor))
  }
  return 500
}

function collectSources(rootDir, sources) {
  const antoraBundles = []
  const classicPages = []

  function findComponentManifest(dir) {
    for (const filename of ['component.yml', 'antora.yml']) {
      const p = path.join(dir, filename)
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p
    }
    return null
  }

  function walkContent(dir, virtualParts) {
    if (!fs.existsSync(dir)) return
    const manifestFile = findComponentManifest(dir)
    if (manifestFile) {
      const meta = yaml.load(fs.readFileSync(manifestFile, 'utf8')) || {}
      const compSlug = meta.name || virtualParts[0] || path.basename(dir)
      let verSlug = virtualParts.length >= 2
        ? virtualParts[1]
        : (meta.version ? String(meta.version).toLowerCase().replace(/[^a-z0-9.-]+/g, '-') : 'v1')
      if (!verSlug || verSlug === '~') verSlug = 'current'
      antoraBundles.push({ dir, meta, compSlug, verSlug, manifestName: path.basename(manifestFile) })
      return
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walkContent(full, [...virtualParts, entry.name])
      } else if (entry.isFile() && entry.name !== 'nav.adoc') {
        classicPages.push({ src: full, virtualParts: [...virtualParts, entry.name] })
      }
    }
  }

  for (const s of sources) {
    const absSource = path.resolve(rootDir, s.source)
    const targetParts = s.target.replace(/^content\/?/, '').split('/').filter(Boolean)
    walkContent(absSource, targetParts)
  }
  return { antoraBundles, classicPages }
}

function resolveRef(ref, scopeComp, scopeVer, scopeMod, pageByKey) {
  const hashIdx = ref.indexOf('#')
  const rawPath = hashIdx >= 0 ? ref.slice(0, hashIdx) : ref
  const anchor = hashIdx >= 0 ? ref.slice(hashIdx) : ''
  let comp = scopeComp
  let ver = scopeVer
  let mod = scopeMod
  let pageRel = rawPath

  const fullMatch = rawPath.match(/^([a-z0-9][a-z0-9.-]*)@([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const verModMatch = rawPath.match(/^([a-z0-9][a-z0-9.-]*)@([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const modMatch = rawPath.match(/^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const localMatch = rawPath.match(/^([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)

  if (fullMatch) {
    ver = fullMatch[1]; comp = fullMatch[2]; mod = fullMatch[3]; pageRel = fullMatch[4]
  } else if (verModMatch) {
    ver = verModMatch[1]; mod = verModMatch[2]; pageRel = verModMatch[3]
  } else if (modMatch) {
    mod = modMatch[1]; pageRel = modMatch[2]
  } else if (localMatch) {
    pageRel = localMatch[1]
  } else if (rawPath.startsWith('/')) {
    const clean = rawPath.replace(/^\/+|\/+$/g, '').replace(/[.](adoc|md)$/, '')
    const hit = pageByKey.get(clean)
    return hit ? { ...hit, anchor } : null
  } else {
    return null
  }

  pageRel = pageRel.replace(/\/index$/, '').replace(/^index$/, '')
  const candidates = [
    pageRel ? `${comp}/${ver}/${mod}/${pageRel}` : `${comp}/${ver}/${mod}`,
  ]
  if (ver && !ver.startsWith('v') && pageRel) {
    candidates.push(`${comp}/v${ver}/${mod}/${pageRel}`)
  }
  for (const key of candidates) {
    const hit = pageByKey.get(key)
    if (hit) return { ...hit, anchor }
  }
  return null
}

function parseNavAdoc(navPath, bundle, modHint, pageByKey) {
  const lines = fs.readFileSync(navPath, 'utf8').replace(/\r\n/g, '\n').split('\n')
  const rawItems = []
  let groupOffset = 0

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('//') || /^=+\s/.test(trimmed) || /^:[A-Za-z0-9_-]+:/.test(trimmed)) {
      continue
    }
    if (/^\.[^.\s]/.test(trimmed)) {
      rawItems.push({ level: 1, raw: trimmed.slice(1).trim(), line: i + 1 })
      groupOffset = 1
      continue
    }
    const listMatch = trimmed.match(/^(\*+)\s+(.+)$/)
    if (listMatch) {
      rawItems.push({ level: listMatch[1].length + groupOffset, raw: listMatch[2].trim(), line: i + 1 })
    }
  }

  const parsed = rawItems.map((item) => {
    const xrefMatch = item.raw.match(/^xref:([^\[]+)\[(.*?)\]$/)
    if (xrefMatch) {
      const target = xrefMatch[1].trim()
      const label = xrefMatch[2].trim()
      const resolved = resolveRef(target, bundle.compSlug, bundle.verSlug, modHint, pageByKey)
      if (!resolved) {
        throw new Error(`${toPosix(navPath)}:${item.line}: broken nav xref target "${target}"`)
      }
      return {
        level: item.level,
        title: label || resolved.title,
        path: `/${resolved.key}`,
        anchor: resolved.anchor || '',
        hasHeadings: resolved.hasHeadings,
      }
    }
    const extMatch = item.raw.match(/^(https?:\/\/[^\[]+)\[(.*?)\]$/)
    if (extMatch) {
      return {
        level: item.level,
        title: extMatch[2].trim() || extMatch[1],
        href: extMatch[1],
        path: '',
      }
    }
    return {
      level: item.level,
      title: item.raw,
      path: '',
    }
  })

  function buildTree(slice, minLevel, keyPrefix) {
    const nodes = []
    for (let i = 0; i < slice.length; i++) {
      if (slice[i].level !== minLevel) continue
      const childrenRaw = []
      let j = i + 1
      while (j < slice.length && slice[j].level > minLevel) {
        childrenRaw.push(slice[j])
        j++
      }
      const item = slice[i]
      const children = buildTree(childrenRaw, minLevel + 1, `${keyPrefix}/${i}`)
      const key = item.path || `${keyPrefix}/${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      nodes.push({
        title: item.title,
        path: item.path || '',
        anchor: item.anchor || '',
        href: item.href || '',
        key,
        showOverview: Boolean(item.path && (item.hasHeadings || children.length > 0)),
        children,
      })
    }
    return nodes
  }

  return buildTree(parsed, 1, `/${bundle.compSlug}/${bundle.verSlug}`)
}

function flattenSequence(nodes, out = []) {
  for (const n of nodes) {
    if (n.path && !n.anchor) out.push(n.path)
    if (n.children?.length) flattenSequence(n.children, out)
  }
  return out
}

export function prepareWorkspace(rootDir, stageDir, options = {}) {
  const site = loadSiteConfig(rootDir, options.baseUrl || null)
  const { antoraBundles, classicPages } = collectSources(rootDir, site.sources)

  const contentDst = path.join(stageDir, 'content')
  const partialsDst = path.join(stageDir, 'partials')
  const examplesDst = path.join(stageDir, 'examples')
  const staticDst = path.join(stageDir, 'static')
  const dataDst = path.join(stageDir, 'data')
  const written = new Set()

  // Group bundles by component to synthesize component/version _index.adoc cleanly
  const components = new Map()
  for (const b of antoraBundles) {
    if (!components.has(b.compSlug)) components.set(b.compSlug, [])
    components.get(b.compSlug).push(b)
  }

  const pageByKey = new Map()
  const stagedFiles = []

  for (const [compSlug, bundles] of components.entries()) {
    bundles.sort((a, b) => versionSortKey(a.meta.version ?? a.verSlug, a.meta.version_weight) - versionSortKey(b.meta.version ?? b.verSlug, b.meta.version_weight))
    const primary = bundles[0]
    const compTitle = primary.meta.title || compSlug
    const compDesc = primary.meta.description || ''
    const compWeight = primary.meta.component_weight ?? primary.meta.weight ?? 50
    const compIndexPath = path.join(contentDst, compSlug, '_index.adoc')
    const compFm = { title: compTitle, weight: compWeight }
    if (compDesc) compFm.description = compDesc
    stagedFiles.push({ dst: compIndexPath, content: renderFrontMatter(compFm) })

    for (let bi = 0; bi < bundles.length; bi++) {
      const b = bundles[bi]
      const verWeight = b.meta.version_weight ?? (bi + 1) * 10
      const verTitle = b.meta.display_version || (b.meta.version ? `Version ${b.meta.version}` : b.verSlug.toUpperCase())
      const verFm = { title: verTitle, weight: verWeight, params: {} }
      if (b.meta.display_version) verFm.params.displayVersion = b.meta.display_version
      if (b.meta.prerelease) verFm.params.prerelease = true
      if (b.meta.version_status) verFm.params.versionStatus = b.meta.version_status
      const notice = b.meta.release_notice || b.meta.asciidoc?.attributes?.['release-notice']
      if (notice) verFm.params.releaseNotice = notice
      if (Object.keys(verFm.params).length === 0) delete verFm.params
      stagedFiles.push({
        dst: path.join(contentDst, compSlug, b.verSlug, '_index.adoc'),
        content: renderFrontMatter(verFm),
        bundleRef: b,
        verFmRef: verFm,
      })

      const modulesDir = path.join(b.dir, 'modules')
      if (!fs.existsSync(modulesDir)) continue
      const modDirs = fs.readdirSync(modulesDir, { withFileTypes: true }).filter((d) => d.isDirectory())
      b.modules = []

      for (let mi = 0; mi < modDirs.length; mi++) {
        const modName = modDirs[mi].name
        const modSlug = modName.toLowerCase()
        const modRoot = path.join(modulesDir, modName)
        const modTitle = b.meta.module_titles?.[modName] || modName.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
        b.modules.push({ name: modName, slug: modSlug, root: modRoot, title: modTitle })

        // Assets & reusable files
        copyTree(path.join(modRoot, 'partials'), path.join(partialsDst, compSlug, b.verSlug, modSlug), written)
        copyTree(path.join(modRoot, 'examples'), path.join(examplesDst, compSlug, b.verSlug, modSlug), written)
        copyTree(path.join(modRoot, 'images'), path.join(staticDst, 'files', compSlug, b.verSlug, modSlug), written)
        copyTree(path.join(modRoot, 'attachments'), path.join(staticDst, 'files', compSlug, b.verSlug, modSlug), written)

        const pagesDir = path.join(modRoot, 'pages')
        let hasModIndex = false
        if (fs.existsSync(pagesDir)) {
          const walkPages = (dir, relParts) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              const full = path.join(dir, entry.name)
              if (entry.isDirectory()) {
                walkPages(full, [...relParts, entry.name])
              } else if (entry.isFile() && (entry.name.endsWith('.adoc') || entry.name.endsWith('.md'))) {
                const isMd = entry.name.endsWith('.md')
                const ext = isMd ? '.md' : '.adoc'
                const isFolderIndex = entry.name === `index${ext}` || entry.name === `_index${ext}`
                const stem = isFolderIndex ? `_index${ext}` : entry.name
                const outRel = [...relParts, stem]
                const parsed = parseAsciiDocPage(
                  fs.readFileSync(full, 'utf8'),
                  entry.name.replace(/[.](adoc|md)$/, '').replace(/-/g, ' '),
                  isMd
                )
                const bodyHeadings = isMd ? /^##\s+/m.test(parsed.body) : /^==\s+/m.test(parsed.body)
                if (relParts.length === 0 && isFolderIndex) hasModIndex = true
                const keyParts = isFolderIndex
                  ? [compSlug, b.verSlug, modSlug, ...relParts]
                  : [compSlug, b.verSlug, modSlug, ...relParts, entry.name.replace(/[.](adoc|md)$/, '')]
                const key = keyParts.join('/')
                if (parsed.frontMatter.weight == null) parsed.frontMatter.weight = 100
                const profileMap = parsed.frontMatter._profile
                let excludedByProfile = false
                if (profileMap) {
                  delete parsed.frontMatter._profile
                  excludedByProfile = Object.entries(profileMap).some(([axis, vals]) => {
                    const exc = site.profiling?.exclude?.[axis] || []
                    const inc = site.profiling?.include?.[axis] || []
                    return vals.some((v) => exc.includes(v) && !inc.includes(v))
                  })
                }
                const pageRec = {
                  key,
                  isMarkdown: isMd,
                  title: parsed.frontMatter.linkTitle || parsed.frontMatter.title,
                  hasHeadings: bodyHeadings,
                  fm: parsed.frontMatter,
                  body: parsed.body,
                  compSlug,
                  verSlug: b.verSlug,
                  modSlug,
                  _excluded: excludedByProfile,
                  dst: path.join(contentDst, compSlug, b.verSlug, modSlug, ...outRel),
                  srcRel: toPosix(path.relative(rootDir, full)),
                }
                pageByKey.set(key, pageRec)
              }
            }
          }
          walkPages(pagesDir, [])
        }
        if (!hasModIndex) {
          const modFm = { title: modTitle, weight: (mi + 1) * 10 }
          const key = `${compSlug}/${b.verSlug}/${modSlug}`
          pageByKey.set(key, {
            key,
            title: modTitle,
            hasHeadings: false,
            fm: modFm,
            body: '',
            compSlug,
            verSlug: b.verSlug,
            modSlug,
            dst: path.join(contentDst, compSlug, b.verSlug, modSlug, '_index.adoc'),
          })
        }
      }
    }
  }

  // Resolve Antora start_page + nav.adoc files & assign weights from nav order
  const navData = { versions: {}, sequences: {} }
  for (const b of antoraBundles) {
    if (b.meta.start_page) {
      const startResolved = resolveRef(b.meta.start_page, b.compSlug, b.verSlug, 'root', pageByKey)
      if (startResolved) {
        const verEntry = stagedFiles.find((f) => f.bundleRef === b && f.verFmRef)
        if (verEntry) {
          verEntry.verFmRef.params = verEntry.verFmRef.params || {}
          verEntry.verFmRef.params.startPage = `/${startResolved.key}`
          verEntry.verFmRef.params.startPageTitle = startResolved.title
          verEntry.content = renderFrontMatter(verEntry.verFmRef)
        }
      }
    }
    let navList = Array.isArray(b.meta.nav) ? b.meta.nav : []
    if (!Array.isArray(b.meta.nav) && b.modules?.length) {
      navList = b.modules
        .map((m) => `modules/${m.name}/nav.adoc`)
        .filter((rel) => fs.existsSync(path.resolve(b.dir, rel)))
    }
    const versionKey = `/${b.compSlug}/${b.verSlug}`
    let nodes = []
    for (const navRel of navList) {
      const absNav = path.resolve(b.dir, navRel)
      if (!fs.existsSync(absNav)) {
        throw new Error(`${toPosix(path.join(b.dir, b.manifestName || 'component.yml'))}: missing nav file "${navRel}"`)
      }
      const modMatch = toPosix(navRel).match(/^modules\/([^/]+)\//)
      const modHint = modMatch ? modMatch[1].toLowerCase() : 'root'
      nodes.push(...parseNavAdoc(absNav, b, modHint, pageByKey))
    }
    // Auto-include any module pages that do not have a nav.adoc entry yet
    if (b.modules?.length) {
      const listedPaths = new Set(flattenSequence(nodes))
      for (const m of b.modules) {
        const modPrefix = `${b.compSlug}/${b.verSlug}/${m.slug}/`
        const unlisted = [...pageByKey.values()]
          .filter((r) => r.key.startsWith(modPrefix) && r.srcRel && !listedPaths.has(`/${r.key}`))
          .sort((a, z) => a.title.localeCompare(z.title))
        if (unlisted.length > 0 && !fs.existsSync(path.join(m.root, 'nav.adoc'))) {
          nodes.push({
            title: m.title,
            path: '',
            anchor: '',
            href: '',
            key: `/${b.compSlug}/${b.verSlug}/${m.slug}`,
            showOverview: false,
            children: unlisted.map((r) => ({
              title: r.title,
              path: `/${r.key}`,
              anchor: '',
              href: '',
              key: `/${r.key}`,
              showOverview: false,
              children: [],
            })),
          })
        }
      }
    }
    if (nodes.length > 0) {
      navData.versions[versionKey] = nodes
      const seq = flattenSequence(nodes)
      navData.sequences[versionKey] = seq
      // Sync Hugo module & page weights from nav order so dropdowns/cards match nav.adoc
      let modWeight = 10
      for (const top of nodes) {
        if (!top.path && top.children?.length) {
          const firstChildWithMod = top.children.find((c) => c.path)
          if (firstChildWithMod) {
            const modKey = firstChildWithMod.path.replace(/^\//, '').split('/').slice(0, 3).join('/')
            const modRec = pageByKey.get(modKey)
            if (modRec) {
              modRec.fm.title = top.title
              modRec.fm.weight = modWeight
              modWeight += 10
            }
          }
        }
      }
      seq.forEach((p, idx) => {
        const rec = pageByKey.get(p.replace(/^\//, ''))
        if (rec) rec.fm.weight = (idx + 1) * 10
      })
    }
  }

  // Emit all staged Antora pages with module + site/antora.yml attributes
  const stageRel = toPosix(path.relative(rootDir, stageDir)) || '.'
  const bundleAttrsMap = new Map()
  for (const b of antoraBundles) {
    bundleAttrsMap.set(`${b.compSlug}/${b.verSlug}`, {
      compTitle: b.meta.title || b.compSlug,
      verRaw: b.meta.version || b.verSlug,
      displayVer: b.meta.display_version || (b.meta.version ? `Version ${b.meta.version}` : b.verSlug.toUpperCase()),
      custom: b.meta.asciidoc?.attributes || {},
    })
  }
  const ctxDigest = crypto.createHash('sha1').update(JSON.stringify({
    globalKeys: site.keys,
    glossary: site.glossary,
    profiling: site.profiling,
    bundleKeys: Object.fromEntries(antoraBundles.map((b) => [`${b.compSlug}/${b.verSlug}`, b.meta.keys || {}])),
  })).digest('hex').slice(0, 8)

  for (const rec of pageByKey.values()) {
    if (rec._excluded) continue
    if (rec.srcRel) {
      rec.fm.params = rec.fm.params || {}
      rec.fm.params.sourceFile = rec.srcRel
    }
    const bMeta = bundleAttrsMap.get(`${rec.compSlug}/${rec.verSlug}`) || {}
    const mergedAttrs = { ...site.asciidocAttributes, ...bMeta.custom }
    const attrLines = [
      `:antora-stage: ${stageRel}`,
      `:antora-component: ${rec.compSlug}`,
      `:antora-version: ${rec.verSlug}`,
      `:antora-module: ${rec.modSlug}`,
      `:dita-ctx-hash: ${ctxDigest}`,
      `:page-component-name: ${rec.compSlug}`,
      `:page-component-title: ${bMeta.compTitle || rec.compSlug}`,
      `:page-component-version: ${bMeta.verRaw || rec.verSlug}`,
      `:page-component-display-version: ${bMeta.displayVer || rec.verSlug}`,
      `:page-version: ${bMeta.verRaw || rec.verSlug}`,
      `:page-module: ${rec.modSlug}`,
      `:page-relative-src-path: ${rec.srcRel || ''}`,
    ]
    for (const [k, v] of Object.entries(mergedAttrs)) {
      if (v === null || v === false) attrLines.push(`:${k}!:`)
      else if (v === true || v === '') attrLines.push(`:${k}:`)
      else attrLines.push(`:${k}: ${String(v).replace(/\r?\n/g, ' ')}`)
    }
    const headerAttrs = attrLines.join('\n') + '\n'
    const outContent = rec.isMarkdown
      ? renderFrontMatter(rec.fm) + rec.body
      : renderFrontMatter(rec.fm) + (rec.body ? `${headerAttrs}\n${rec.body}` : '')
    stagedFiles.push({ dst: rec.dst, content: outContent })
  }

  // Build DITA keys, glossary, profiling context & relationship table (reltable.json)
  const scopedKeys = {}
  const scopedGlossary = { ...site.glossary }
  const pageSources = {}
  for (const [k, rec] of pageByKey.entries()) {
    if (!rec._excluded && rec.body !== undefined) {
      pageSources[k] = {
        path: `/${k}`,
        title: rec.title,
        description: rec.fm?.description || '',
        topicType: rec.fm?.topicType || '',
        body: rec.body,
      }
    }
  }

  const reltable = {}
  const addRelEntry = (fromKey, group, targetPage) => {
    if (!fromKey || !targetPage || fromKey === targetPage.key || targetPage._excluded) return
    const urlPath = `/${fromKey}`
    reltable[urlPath] ??= { concepts: [], tasks: [], references: [], troubleshooting: [], related: [] }
    const bucket = reltable[urlPath][group] || (reltable[urlPath].related)
    if (!bucket.some((x) => x.path === `/${targetPage.key}`)) {
      bucket.push({
        title: targetPage.title,
        path: `/${targetPage.key}`,
        description: targetPage.fm?.description || '',
        topicType: targetPage.fm?.topicType || '',
      })
    }
  }

  const roleToGroup = (role) => {
    const r = String(role || '').toLowerCase()
    if (r === 'concept' || r === 'concepts') return 'concepts'
    if (r === 'task' || r === 'tasks') return 'tasks'
    if (r === 'reference' || r === 'references') return 'references'
    if (r === 'troubleshooting') return 'troubleshooting'
    return 'related'
  }

  const processRelRows = (rows, compSlug, verSlug) => {
    for (const row of rows || []) {
      const members = []
      for (const [col, refs] of Object.entries(row || {})) {
        const role = col === 'topics' ? 'related' : col
        for (const refStr of Array.isArray(refs) ? refs : [refs]) {
          if (!refStr) continue
          const resolved = resolveRef(String(refStr), compSlug, verSlug, 'root', pageByKey)
          if (!resolved) {
            throw new Error(`reltable (${compSlug}/${verSlug}): unresolved target "${refStr}"`)
          }
          members.push({ role: resolved.fm?.topicType || role, page: resolved })
        }
      }
      for (const a of members) {
        for (const b of members) {
          if (a.page.key !== b.page.key) {
            addRelEntry(a.page.key, roleToGroup(b.role), b.page)
          }
        }
      }
    }
  }

  processRelRows(site.reltable, 'guide', 'v1')
  for (const b of antoraBundles) {
    const scopeKey = `${b.compSlug}/${b.verSlug}`
    scopedKeys[scopeKey] = { ...site.keys, ...(b.meta.keys || {}) }
    if (b.meta.glossary && typeof b.meta.glossary === 'object') {
      Object.assign(scopedGlossary, b.meta.glossary)
    }
    if (Array.isArray(b.meta.reltable)) {
      processRelRows(b.meta.reltable, b.compSlug, b.verSlug)
    }
  }

  const reltablePath = path.join(dataDst, 'reltable.json')
  written.add(toPosix(reltablePath))
  writeIfChanged(reltablePath, JSON.stringify(reltable, null, 2))

  const ditaContextPath = path.join(dataDst, 'dita-context.json')
  written.add(toPosix(ditaContextPath))
  writeIfChanged(ditaContextPath, JSON.stringify({
    globalKeys: site.keys,
    scopedKeys,
    glossary: scopedGlossary,
    profiling: site.profiling,
    pageSources,
  }))

  for (const f of stagedFiles) {
    written.add(toPosix(f.dst))
    writeIfChanged(f.dst, f.content)
  }

  // Copy classic Hugo content files (search.adoc + PKG_ROOT search.adoc fallback for npm installs)
  let hasSearchPage = false
  for (const c of classicPages) {
    if (c.virtualParts.join('/') === 'search.adoc') hasSearchPage = true
    const dst = path.join(contentDst, ...c.virtualParts)
    written.add(toPosix(dst))
    writeIfChanged(dst, fs.readFileSync(c.src))
  }
  const pkgSearch = path.join(PKG_ROOT, 'content', 'search.adoc')
  if (!hasSearchPage && fs.existsSync(pkgSearch)) {
    const dst = path.join(contentDst, 'search.adoc')
    written.add(toPosix(dst))
    writeIfChanged(dst, fs.readFileSync(pkgSearch))
  }

  // Filter nav entries pointing to excluded pages cleanly
  const isNavItemVisible = (item) => {
    if (!item) return false
    if (item.path) {
      const hit = pageByKey.get(item.path.replace(/^\//, ''))
      if (!hit || hit._excluded) return false
    }
    if (item.children?.length) {
      item.children = item.children.filter(isNavItemVisible)
    }
    return Boolean(item.path || item.href || item.children?.length)
  }
  for (const [vk, list] of Object.entries(navData.versions)) {
    navData.versions[vk] = list.filter(isNavItemVisible)
    navData.sequences[vk] = flattenSequence(navData.versions[vk])
  }

  // Emit data/nav.json
  const navJsonPath = path.join(dataDst, 'nav.json')
  written.add(toPosix(navJsonPath))
  writeIfChanged(navJsonPath, JSON.stringify(navData, null, 2))

  // Emit .hugo/hugo.toml pointing cleanly at project/package layouts + staged content/data/static
  const staticDirs = []
  const pkgStatic = path.join(PKG_ROOT, 'static')
  const userStatic = path.join(rootDir, 'static')
  if (fs.existsSync(pkgStatic)) staticDirs.push(toPosix(pkgStatic))
  if (fs.existsSync(userStatic) && path.resolve(userStatic) !== path.resolve(pkgStatic)) {
    staticDirs.push(toPosix(userStatic))
  }
  staticDirs.push(toPosix(staticDst))

  const rootTomlLines = [
    `baseURL = '${site.baseURL}'`,
    `languageCode = '${site.languageCode}'`,
    `title = '${site.title.replace(/'/g, "''")}'`,
    `disableKinds = ['taxonomy', 'term', 'RSS']`,
    `contentDir = '${toPosix(contentDst)}'`,
    `dataDir = '${toPosix(dataDst)}'`,
    `staticDir = [${staticDirs.map((s) => `'${s}'`).join(', ')}]`,
    `ignoreFiles = ['(^|[\\\\\\\\/])nav\\\\.adoc$', '(^|[\\\\\\\\/])component\\\\.yml$', '(^|[\\\\\\\\/])antora\\\\.yml$', '(^|[\\\\\\\\/])\\\\.asciidoctorconfig']`,
  ]
  const layoutsCandidate = fs.existsSync(path.join(rootDir, 'layouts'))
    ? path.join(rootDir, 'layouts')
    : (!site.theme ? path.join(PKG_ROOT, 'layouts') : null)
  if (layoutsCandidate && fs.existsSync(layoutsCandidate)) {
    rootTomlLines.push(`layoutDir = '${toPosix(layoutsCandidate)}'`)
  }
  const archetypesCandidate = fs.existsSync(path.join(rootDir, 'archetypes'))
    ? path.join(rootDir, 'archetypes')
    : (!site.theme ? path.join(PKG_ROOT, 'archetypes') : null)
  if (archetypesCandidate && fs.existsSync(archetypesCandidate)) {
    rootTomlLines.push(`archetypeDir = '${toPosix(archetypesCandidate)}'`)
  }
  if (site.theme) {
    const themesDirVal = site.themesDir
      ? toPosix(path.resolve(rootDir, site.themesDir))
      : toPosix(path.join(rootDir, 'themes'))
    rootTomlLines.push(`themesDir = '${themesDirVal}'`)
    rootTomlLines.push(`theme = '${site.theme}'`)
  }
  rootTomlLines.push(
    '',
    '[outputs]',
    "home = ['html', 'json']",
    '',
    '[params]',
    `tagline = '${String(site.params.tagline || '').replace(/'/g, "''")}'`,
    `copyright = '${String(site.params.copyright || '').replace(/'/g, "''")}'`,
    `editBaseURL = '${String(site.params.editBaseURL || '').replace(/'/g, "''")}'`,
    `feedbackEnabled = ${Boolean(site.params.feedbackEnabled)}`,
    `stageDir = '${stageRel}'`,
    '',
    '[security.exec]',
    "allow = ['^asciidoctor$']",
    '',
    '[markup.asciidocExt]',
    "safeMode = 'server'",
    '',
    '[markup.asciidocExt.attributes]',
    "toc = ''",
    "toclevels = '3'",
    "'idprefix' = ''",
    "'idseparator' = '-'",
    "experimental = ''",
    "sectanchors = ''",
    "'figure-caption!' = ''"
  )
  const hugoCfgPath = path.join(stageDir, 'hugo.toml')
  written.add(toPosix(hugoCfgPath))
  writeIfChanged(hugoCfgPath, rootTomlLines.join('\n') + '\n')

  pruneStale(stageDir, written)
  return hugoCfgPath
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('antora-prepare.mjs')) {
  const args = process.argv.slice(2)
  let source = process.cwd()
  let stage = path.join(source, '.hugo')
  let baseUrl = null
  let watch = false
  let printUrl = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--source') source = path.resolve(args[++i])
    else if (args[i] === '--stage') stage = path.resolve(args[++i])
    else if (args[i] === '--base-url') baseUrl = args[++i]
    else if (args[i] === '--watch') watch = true
    else if (args[i] === '--print-url') printUrl = true
  }
  if (printUrl) {
    process.stdout.write(loadSiteConfig(source, baseUrl).baseURL + '\n')
    process.exit(0)
  }
  const cfgPath = prepareWorkspace(source, stage, { baseUrl })
  if (!watch) {
    process.stdout.write(cfgPath + '\n')
  } else {
    let timer = null
    const trigger = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          prepareWorkspace(source, stage, { baseUrl })
        } catch (err) {
          console.error(err.message)
        }
      }, 120)
    }
    const cfg = loadSiteConfig(source, baseUrl)
    const watchSet = new Set([
      path.join(source, 'content'),
      path.join(source, 'snippets'),
      path.join(source, 'examples'),
      path.join(source, 'static', 'files'),
      path.join(source, 'site.yml'),
      path.join(source, 'hugo.toml'),
      ...cfg.sources.map((s) => path.resolve(source, s.source)),
    ])
    for (const t of watchSet) {
      if (fs.existsSync(t)) {
        fs.watch(t, { recursive: fs.statSync(t).isDirectory() }, trigger)
      }
    }
    process.stdin.resume()
  }
}

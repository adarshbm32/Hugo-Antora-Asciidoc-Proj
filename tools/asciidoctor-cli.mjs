import fs from 'node:fs'
import path from 'node:path'
import * as yaml from 'js-yaml'
import * as emoji from 'node-emoji'
import {
  BlockProcessor,
  convert,
  getVersion,
  IncludeProcessor,
  InlineMacroProcessor,
  Postprocessor,
  Registry,
  TreeProcessor,
} from '@asciidoctor/core'

function parseArgs(argv) {
  const opts = {
    attributes: {},
    standalone: true,
    safe: 'server',
    baseDir: process.cwd(),
    outFile: '-',
    input: '-',
    version: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-v' || arg === '-V' || arg === '--version') {
      opts.version = true
    } else if (arg === '-s' || arg === '--no-header-footer') {
      opts.standalone = false
    } else if (arg === '-a' || arg === '--attribute') {
      applyAttr(opts.attributes, argv[++i] ?? '')
    } else if (arg.startsWith('--attribute=')) {
      applyAttr(opts.attributes, arg.slice('--attribute='.length))
    } else if (arg === '-S' || arg === '--safe-mode') {
      opts.safe = argv[++i] ?? 'server'
    } else if (arg.startsWith('--safe-mode=')) {
      opts.safe = arg.slice('--safe-mode='.length)
    } else if (arg === '-B' || arg === '--base-dir') {
      opts.baseDir = path.resolve(argv[++i] ?? process.cwd())
    } else if (arg.startsWith('--base-dir=')) {
      opts.baseDir = path.resolve(arg.slice('--base-dir='.length))
    } else if (arg === '-o' || arg === '--out-file') {
      opts.outFile = argv[++i] ?? '-'
    } else if (arg.startsWith('--out-file=')) {
      opts.outFile = arg.slice('--out-file='.length)
    } else if (arg === '-') {
      opts.input = '-'
    } else if (!arg.startsWith('-')) {
      opts.input = arg
    }
  }
  return opts
}

function applyAttr(map, expr) {
  const eq = expr.indexOf('=')
  if (eq === -1) {
    if (expr.endsWith('!')) map[expr.slice(0, -1)] = null
    else if (expr) map[expr] = ''
    return
  }
  const key = expr.slice(0, eq)
  const val = expr.slice(eq + 1)
  if (key.endsWith('!')) map[key.slice(0, -1)] = null
  else map[key] = val
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function expandEmojiShortcodes(html) {
  return html.replace(/(<(?:code|pre|script|style|a)\b[^>]*>[\s\S]*?<\/(?:code|pre|script|style|a)>|<[^>]+>)|:([a-z0-9_+-]{2,40}):/gi, (full, tagOrCode, codeName) => {
    if (tagOrCode) return tagOrCode
    const glyph = emoji.get(codeName)
    if (!glyph || glyph === `:${codeName}:`) return full
    const label = codeName.replace(/[_-]+/g, ' ')
    return `<span class="doc-emoji" role="img" aria-label="${escapeHtml(label)}">${glyph}</span>`
  })
}

function sliceIncludeContent(rawText, attrs) {
  let lines = rawText.replace(/\r\n/g, '\n').split('\n')
  const tagExpr = attrs?.tag || attrs?.tags
  if (tagExpr) {
    const wanted = new Set(String(tagExpr).split(/[;,]/).map((s) => s.trim()).filter(Boolean))
    const selected = []
    let activeTag = null
    for (const line of lines) {
      const startMatch = line.match(/tag::([A-Za-z0-9_-]+)\[\]/)
      if (startMatch) {
        if (wanted.has(startMatch[1])) activeTag = startMatch[1]
        continue
      }
      const endMatch = line.match(/end::([A-Za-z0-9_-]+)\[\]/)
      if (endMatch) {
        if (endMatch[1] === activeTag) activeTag = null
        continue
      }
      if (activeTag) selected.push(line)
    }
    lines = selected
  }
  if (attrs?.lines) {
    const ranges = String(attrs.lines).split(/[;,]/).map((s) => s.trim()).filter(Boolean)
    const picked = []
    for (const r of ranges) {
      const m = r.match(/^(\d+)\.\.(-?\d+)$/)
      if (m) {
        const start = Math.max(1, parseInt(m[1], 10))
        const endRaw = parseInt(m[2], 10)
        const end = endRaw < 0 ? lines.length : Math.min(lines.length, endRaw)
        for (let i = start; i <= end; i++) picked.push(lines[i - 1])
      } else if (/^\d+$/.test(r)) {
        const idx = parseInt(r, 10)
        if (idx >= 1 && idx <= lines.length) picked.push(lines[idx - 1])
      }
    }
    lines = picked
  }
  return lines.join('\n')
}

function extractTopDlItems(dlInner) {
  const items = []
  let pos = 0
  const len = dlInner.length
  while (pos < len) {
    const dtStart = dlInner.indexOf('<dt', pos)
    if (dtStart === -1) break
    const dtOpenEnd = dlInner.indexOf('>', dtStart)
    const dtClose = dlInner.indexOf('</dt>', dtOpenEnd)
    if (dtOpenEnd === -1 || dtClose === -1) break
    const term = dlInner.slice(dtOpenEnd + 1, dtClose).trim()
    const ddStart = dlInner.indexOf('<dd>', dtClose)
    if (ddStart === -1) break
    let depth = 1
    let scan = ddStart + 4
    let ddEnd = -1
    while (scan < len) {
      const nextOpen = dlInner.indexOf('<dd>', scan)
      const nextClose = dlInner.indexOf('</dd>', scan)
      if (nextClose === -1) break
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth++
        scan = nextOpen + 4
      } else {
        depth--
        if (depth === 0) {
          ddEnd = nextClose
          pos = nextClose + 5
          break
        }
        scan = nextClose + 5
      }
    }
    if (ddEnd === -1) break
    items.push({ term, body: dlInner.slice(ddStart + 4, ddEnd).trim() })
  }
  return items
}

function loadDitaContext(baseDir, source) {
  const stage = source.match(/^:antora-stage:\s*(.+)$/m)?.[1]?.trim()
  const comp = source.match(/^:antora-component:\s*(.+)$/m)?.[1]?.trim() || ''
  const ver = source.match(/^:antora-version:\s*(.+)$/m)?.[1]?.trim() || ''
  const mod = source.match(/^:antora-module:\s*(.+)$/m)?.[1]?.trim() || ''
  let ctx = { globalKeys: {}, scopedKeys: {}, glossary: {}, profiling: { exclude: {}, include: {}, flag: {} }, pageSources: {} }
  const ctxCandidates = [
    stage ? path.resolve(baseDir, stage, 'data', 'dita-context.json') : null,
    path.resolve(baseDir, 'data', 'dita-context.json'),
  ].filter(Boolean)
  for (const ctxPath of ctxCandidates) {
    if (fs.existsSync(ctxPath)) {
      try { ctx = JSON.parse(fs.readFileSync(ctxPath, 'utf8')); break } catch {}
    }
  }
  const mergedKeys = { ...(ctx.globalKeys || {}), ...(ctx.scopedKeys?.[`${comp}/${ver}`] || {}) }
  return { stage, comp, ver, mod, ctx, mergedKeys }
}

function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function extractPageSection(bodyText, sectionId) {
  const lines = bodyText.replace(/\r\n/g, '\n').split('\n')
  const wanted = String(sectionId || '').replace(/^#/, '').toLowerCase()
  let startIdx = -1
  let level = 0
  for (let i = 0; i < lines.length; i++) {
    const anchorMatch = lines[i].match(/^(?:\[\[([A-Za-z0-9_-]+)\]\]|\[#([A-Za-z0-9_-]+)\])$/)
    if (anchorMatch) {
      const aid = (anchorMatch[1] || anchorMatch[2] || '').toLowerCase()
      const nextH = lines[i + 1]?.match(/^(=+)\s+(.+)$/)
      if (aid === wanted && nextH) {
        startIdx = i + 2
        level = nextH[1].length
        break
      }
    }
    const hMatch = lines[i].match(/^(=+)\s+(.+)$/)
    if (hMatch && slugifyHeading(hMatch[2]) === wanted) {
      startIdx = i + 1
      level = hMatch[1].length
      break
    }
  }
  if (startIdx === -1) return null
  const out = []
  for (let i = startIdx; i < lines.length; i++) {
    const hMatch = lines[i].match(/^(=+)\s+/)
    if (hMatch && hMatch[1].length <= level) break
    out.push(lines[i])
  }
  return out.join('\n').trim()
}

function resolvePageCoordinateKey(rawTarget, scopeComp, scopeVer, scopeMod, pageSources) {
  const clean = rawTarget.replace(/^\/+/, '').replace(/\\/g, '/')
  const full = clean.match(/^([a-z0-9][a-z0-9.-]*)@([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const verMod = clean.match(/^([a-z0-9][a-z0-9.-]*)@([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const modPage = clean.match(/^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  const localPage = clean.match(/^([a-z0-9][a-z0-9/.-]*)[.](adoc|md)$/)
  let key = null
  if (full) key = `${full[2]}/${full[1]}/${full[3]}/${full[4]}`
  else if (verMod) key = `${scopeComp}/${verMod[1]}/${verMod[2]}/${verMod[3]}`
  else if (modPage) key = `${scopeComp}/${scopeVer}/${modPage[1]}/${modPage[2]}`
  else if (localPage) key = `${scopeComp}/${scopeVer}/${scopeMod}/${localPage[1]}`
  if (key) key = key.replace(/\/index$/, '')
  return key && pageSources[key] ? key : null
}

function parseMacroOptions(rawOpts) {
  const opts = {}
  for (const part of String(rawOpts || '').split(',')) {
    const eq = part.indexOf('=')
    if (eq > 0) {
      const k = part.slice(0, eq).trim()
      const v = part.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
      opts[k] = v
    }
  }
  return opts
}

function resolveFileIncludeTarget(baseDir, ditaInfo, target, attrs) {
  let mod = (ditaInfo.mod || '').toLowerCase()
  let kind = 'partial'
  let rel = target

  const keyMatch = target.match(/^key\$(.+)$/)
  if (keyMatch) {
    const kVal = ditaInfo.mergedKeys[keyMatch[1].trim()]
    if (!kVal) throw new Error(`Unknown key in include::${target}`)
    target = String(kVal)
  }

  const m = target.match(/^(?:([a-z0-9-]+):)?(partial|example)\$(.+)$/)
  if (m) {
    mod = (m[1] || mod).toLowerCase()
    kind = m[2]
    rel = m[3]
  } else {
    const relMatch = target.match(/^(?:\.\.\/(partials|examples)\/|(\{partialsdir\}|\{examplesdir\})\/|(partials|examples|snippets)\/)(.+)$/)
    if (!relMatch) return null
    kind = (relMatch[1] === 'examples' || relMatch[2] === '{examplesdir}' || relMatch[3] === 'examples') ? 'example' : 'partial'
    rel = relMatch[4]
  }
  rel = rel.replace(/^\/+/, '').replace(/\\/g, '/')
  const root = path.resolve(baseDir)
  const candidates = []
  const subDir = kind === 'partial' ? 'partials' : 'examples'
  if (ditaInfo.comp && ditaInfo.ver && mod) {
    if (ditaInfo.stage) {
      const stageRoot = path.resolve(root, ditaInfo.stage, subDir, ditaInfo.comp, ditaInfo.ver, mod)
      candidates.push({ dir: stageRoot, file: path.resolve(stageRoot, rel) })
    }
    const baseModRoot = path.resolve(root, subDir, ditaInfo.comp, ditaInfo.ver, mod)
    candidates.push({ dir: baseModRoot, file: path.resolve(baseModRoot, rel) })
  }
  const fallbackDir = path.resolve(root, kind === 'partial' ? 'snippets' : 'examples')
  candidates.push({ dir: fallbackDir, file: path.resolve(fallbackDir, rel) })
  for (const c of candidates) {
    if (c.file.startsWith(c.dir + path.sep) && fs.existsSync(c.file) && fs.statSync(c.file).isFile()) {
      return { file: c.file, content: sliceIncludeContent(fs.readFileSync(c.file, 'utf8'), attrs) }
    }
  }
  throw new Error(`Include target not found: ${target}`)
}

function expandDitaConrefs(source, baseDir, ditaInfo, visited = new Set()) {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const out = []
  let activeFence = null
  for (const line of lines) {
    const trimmed = line.trim()
    if (!activeFence) {
      if (/^(----|\.\.\.\.|\+\+\+\+)$/.test(trimmed)) {
        activeFence = trimmed
        out.push(line)
        continue
      }
      const m = line.match(/^(conref|conkeyref)::([^\[\n]+)\[(.*?)\]\s*$/)
      if (m) {
        const [, macro, rawTarget, rawOpts] = m
        let target = rawTarget.trim()
        const opts = parseMacroOptions(rawOpts)
        if (macro === 'conkeyref') {
          const [keyName, frag] = target.split('#')
          const resolvedKey = ditaInfo.mergedKeys[keyName.trim()]
          if (!resolvedKey) throw new Error(`Unknown DITA conkeyref key "${keyName}"`)
          target = frag ? `${resolvedKey}#${frag}` : String(resolvedKey)
        }
        const visitKey = `${macro}:${target}:${rawOpts}`
        if (visited.has(visitKey)) throw new Error(`Circular conref detected: ${target}`)
        const nextVisited = new Set(visited)
        nextVisited.add(visitKey)

        const [pathPart, hashPart] = target.split('#')
        const sectionId = hashPart || opts.id || opts.section
        if (/\.(adoc|md)$/.test(pathPart) && !pathPart.includes('$')) {
          const pageKey = resolvePageCoordinateKey(pathPart, ditaInfo.comp, ditaInfo.ver, ditaInfo.mod, ditaInfo.ctx.pageSources || {})
          if (pageKey) {
            let raw = ditaInfo.ctx.pageSources[pageKey].body
            if (sectionId) {
              const sec = extractPageSection(raw, sectionId)
              if (sec === null) throw new Error(`DITA conref section "#${sectionId}" not found in "${pathPart}"`)
              raw = sec
            } else if (opts.tag || opts.tags || opts.lines) {
              raw = sliceIncludeContent(raw, opts)
            }
            out.push(expandDitaConrefs(raw, baseDir, ditaInfo, nextVisited))
            continue
          }
        }
        const fileRes = resolveFileIncludeTarget(baseDir, ditaInfo, pathPart, opts)
        if (fileRes) {
          const raw = sectionId ? (extractPageSection(fileRes.content, sectionId) ?? fileRes.content) : fileRes.content
          out.push(expandDitaConrefs(raw, baseDir, ditaInfo, nextVisited))
          continue
        }
        if (macro === 'conkeyref' && !target.includes('$') && !target.endsWith('.adoc') && !target.endsWith('.md')) {
          out.push(target)
          continue
        }
        throw new Error(`DITA ${macro} target not found: ${target}`)
      }
    } else if (trimmed === activeFence) {
      activeFence = null
    }
    out.push(line)
  }
  return out.join('\n')
}

function createAntoraRegistry(baseDir, ditaInfo) {
  class AntoraIncludeProcessor extends IncludeProcessor {
    handles(doc, target) {
      return /^(key\$|([a-z0-9-]+:)?(partial|example)\$)/.test(target) ||
        /^(\.\.\/(partials|examples)\/|(\{partialsdir\}|\{examplesdir\})\/|(partials|examples|snippets)\/)/.test(target)
    }

    process(doc, reader, target, attrs) {
      const res = resolveFileIncludeTarget(baseDir, ditaInfo, target, attrs)
      if (!res) throw new Error(`Include target not found: ${target}`)
      reader.pushInclude(res.content, res.file, target, 1, attrs)
    }
  }

  class AntoraXrefProcessor extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const rawLabel = attrs && attrs[1] !== undefined ? String(attrs[1]) : ''
      if (target.startsWith('#')) {
        const label = rawLabel || target.slice(1)
        return this.createAnchor(parent, label, { type: 'xref', target })
      }
      if (target.startsWith('attachment$')) {
        const file = target.slice('attachment$'.length).replace(/^\/+/, '')
        const label = rawLabel || path.posix.basename(file)
        return this.createAnchor(parent, label, { type: 'link', target: `antora-file:${file}` })
      }
      const label = rawLabel || '__ANTORA_AUTO_TITLE__'
      return this.createAnchor(parent, label, { type: 'link', target: `antora-xref:${target}` })
    }
  }

  function renderDiagramHtml(kind, src, attrs = {}) {
    const title = attrs?.title ? String(attrs.title).trim() : ''
    let payload = src
    if (kind === 'chart') {
      const trimmed = src.trim()
      if (trimmed && !trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        try {
          payload = JSON.stringify(yaml.load(trimmed))
        } catch {
          payload = src
        }
      }
    }
    const engine = attrs?.engine || attrs?.[2] || ''
    const cleanEngine = engine && /^[a-z]+$/i.test(String(engine)) ? String(engine).toLowerCase() : ''
    const engineAttr = cleanEngine ? ` data-diagram-engine="${escapeHtml(cleanEngine)}"` : ''
    const captionHtml = title ? `<figcaption class="diagram-caption">${escapeHtml(title)}</figcaption>` : ''
    if (kind === 'mermaid') {
      return `<figure class="diagram-block mermaid-wrap" data-diagram="mermaid"${engineAttr}><div class="mermaid">${escapeHtml(payload)}</div>${captionHtml}</figure>`
    }
    return `<figure class="diagram-block ${kind}-wrap" data-diagram="${escapeHtml(kind)}"${engineAttr}><div class="diagram-stage ${kind}-diagram"><pre class="diagram-src">${escapeHtml(payload)}</pre></div>${captionHtml}</figure>`
  }

  class DiagramBlockProcessor extends BlockProcessor {
    constructor(name, kind, config = {}) {
      super(name, { contexts: ['literal', 'listing', 'open', 'example'], content_model: 'raw', ...config })
      this.diagramKind = kind
    }

    process(parent, reader, attrs) {
      return this.createPassBlock(parent, renderDiagramHtml(this.diagramKind, reader.getLines().join('\n'), attrs))
    }
  }

  class BadgeInlineMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const tone = String(attrs?.[1] || 'info').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'info'
      return this.createInlinePass(parent, `<span class="doc-badge doc-badge-${tone}">${escapeHtml(target)}</span>`)
    }
  }

  class HttpEndpointMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const method = target.toUpperCase().replace(/[^A-Z]/g, '') || 'GET'
      const endpointPath = String(attrs?.[1] || '/')
      const kind = method.toLowerCase()
      return this.createInlinePass(
        parent,
        `<span class="http-endpoint http-${kind}"><kbd class="http-method">${escapeHtml(method)}</kbd><code>${escapeHtml(endpointPath)}</code></span>`
      )
    }
  }

  class EmojiInlineMacro extends InlineMacroProcessor {
    process(parent, target) {
      const glyph = emoji.get(target)
      if (!glyph || glyph === `:${target}:`) return this.createInlinePass(parent, escapeHtml(`:${target}:`))
      const label = target.replace(/[_-]+/g, ' ')
      return this.createInlinePass(parent, `<span class="doc-emoji" role="img" aria-label="${escapeHtml(label)}">${glyph}</span>`)
    }
  }

  class DitaKeyrefMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const [keyName, frag] = target.split('#')
      const val = ditaInfo.mergedKeys[keyName.trim()]
      if (val === undefined || val === null) {
        throw new Error(`Unknown DITA keyref "${target}"`)
      }
      const rawLabel = attrs && attrs[1] !== undefined ? String(attrs[1]) : ''
      const strVal = String(val)
      if (/^(https?:\/\/|mailto:)/i.test(strVal)) {
        const href = frag ? `${strVal}#${frag}` : strVal
        return this.createAnchor(parent, rawLabel || strVal, { type: 'link', target: href })
      }
      if (/\.(adoc|md)(#.*)?$/i.test(strVal) || strVal.includes(':') || strVal.startsWith('/')) {
        const ref = frag && !strVal.includes('#') ? `${strVal}#${frag}` : strVal
        return this.createAnchor(parent, rawLabel || '__ANTORA_AUTO_TITLE__', { type: 'link', target: `antora-xref:${ref}` })
      }
      return this.createInlinePass(parent, `<span class="dita-keytext" data-key="${escapeHtml(keyName.trim())}">${escapeHtml(rawLabel || strVal)}</span>`)
    }
  }

  class DitaTermMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const slug = target.trim().toLowerCase()
      const entry = ditaInfo.ctx.glossary?.[target.trim()] || ditaInfo.ctx.glossary?.[slug]
      if (!entry) throw new Error(`Unknown glossary term "${target}"`)
      const label = (attrs && attrs[1] ? String(attrs[1]) : '') || (typeof entry === 'string' ? target : entry.term || target)
      const def = typeof entry === 'string' ? entry : (entry.definition || entry.shortdesc || '')
      return this.createInlinePass(
        parent,
        `<abbr class="dita-term" tabindex="0" title="${escapeHtml(def)}">${escapeHtml(label)}</abbr>`
      )
    }
  }

  class DitaCondMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const eq = target.indexOf('=')
      const axis = (eq > 0 ? target.slice(0, eq) : 'audience').toLowerCase().replace(/[^a-z0-9-]/g, '')
      const vals = (eq > 0 ? target.slice(eq + 1) : target).toLowerCase().replace(/[^a-z0-9_,-]/g, '').replace(/,/g, '_')
      const valList = vals.split('_').filter(Boolean)
      const exc = ditaInfo.ctx.profiling?.exclude?.[axis] || []
      const inc = ditaInfo.ctx.profiling?.include?.[axis] || []
      if (valList.some((v) => exc.includes(v) && !inc.includes(v))) {
        return this.createInlinePass(parent, '')
      }
      const text = String(attrs?.[1] || '')
      return this.createInlinePass(
        parent,
        `<span class="dita-cond-inline" data-cond-${axis}="${escapeHtml(valList.join(' '))}">${escapeHtml(text)}</span>`
      )
    }
  }

  class AbbrInlineMacro extends InlineMacroProcessor {
    process(parent, target, attrs) {
      const exp = String(attrs?.[1] || '').trim()
      if (!exp) return this.createInlinePass(parent, escapeHtml(target))
      return this.createInlinePass(parent, `<abbr title="${escapeHtml(exp)}">${escapeHtml(target)}</abbr>`)
    }
  }

  class TreeBlockProcessor extends BlockProcessor {
    constructor(name, config) {
      super(name, { contexts: ['literal', 'listing', 'open', 'example'], content_model: 'raw', ...config })
    }

    process(parent, reader) {
      const src = reader.getLines().join('\n')
      return this.createPassBlock(parent, `<div class="doc-tree"><pre>${escapeHtml(src)}</pre></div>`)
    }
  }

  const SEMANTIC_TITLES = {
    prereq: 'Prerequisites',
    result: 'Expected result',
    postreq: 'Next steps',
    symptom: 'Symptom',
    cause: 'Possible cause',
    remedy: 'Remedy',
  }
  const COND_AXES = ['audience', 'platform', 'product', 'edition', 'delivery', 'otherprops']

  class MarkRichBlocks extends TreeProcessor {
    process(doc) {
      const prof = ditaInfo.ctx.profiling || {}
      const visit = (node) => {
        const blocks = node.getBlocks ? node.getBlocks() : []
        if (Array.isArray(node.blocks)) {
          node.blocks = blocks.filter((b) => {
            for (const axis of COND_AXES) {
              const raw = b.getAttribute ? b.getAttribute(axis) : null
              if (!raw) continue
              const vals = String(raw).toLowerCase().split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
              const exc = prof.exclude?.[axis] || []
              const inc = prof.include?.[axis] || []
              if (vals.length && vals.every((v) => exc.includes(v) && !inc.includes(v))) {
                return false
              }
            }
            return true
          })
        }
        for (const b of (node.getBlocks ? node.getBlocks() : [])) {
          const style = b.getStyle ? b.getStyle() : ''
          if (style === 'tabs' || style === 'cards') {
            b.setStyle(null)
            b.addRole(style === 'tabs' ? 'doc-tabs-src' : 'doc-cards-src')
            const grp = b.getAttribute('group') || b.getAttribute('sync-id')
            if (grp) b.addRole(`tabgrp-${String(grp).replace(/[^a-zA-Z0-9_-]/g, '')}`)
          } else if (style === 'source') {
            const hl = b.getAttribute('highlight')
            if (hl) b.addRole(`hl-${String(hl).replace(/[^0-9,.-]/g, '').replace(/,/g, '_')}`)
          }
          const roles = b.getRoles ? b.getRoles() : []
          for (const r of roles) {
            if (SEMANTIC_TITLES[r] && !b.hasTitle?.()) {
              b.title = SEMANTIC_TITLES[r]
            }
          }
          let hasCond = false
          for (const axis of COND_AXES) {
            const raw = b.getAttribute ? b.getAttribute(axis) : null
            if (!raw) continue
            hasCond = true
            const vals = String(raw).toLowerCase().split(/[,\s]+/).map((s) => s.replace(/[^a-z0-9_-]/g, '')).filter(Boolean)
            if (vals.length) {
              b.addRole(`dcond-${axis}--${vals.join('_')}`)
              for (const v of vals) {
                const flagText = prof.flag?.[axis]?.[v]
                if (flagText) b.addRole(`dflag--${String(flagText).replace(/[^a-zA-Z0-9_-]/g, '_')}`)
              }
            }
          }
          if (hasCond) b.addRole('dita-cond')
          visit(b)
        }
      }
      visit(doc)
      return doc
    }
  }

  let tabCounter = 0
  class TransformRichHtml extends Postprocessor {
    process(doc, html) {
      let out = html.replace(
        /<div([^>]*class="exampleblock (?:doc-tabs-src|doc-cards-src)[^"]*"[^>]*)>\s*<div class="content">\s*<div class="dlist">\s*<dl>([\s\S]*?)<\/dl>\s*<\/div>\s*<\/div>\s*<\/div>/g,
        (full, attrs, dlInner) => {
          const items = extractTopDlItems(dlInner)
          if (!items.length) return full
          if (attrs.includes('doc-tabs-src')) {
            const id = `adoc-tabs-${++tabCounter}`
            const grpMatch = attrs.match(/tabgrp-([a-zA-Z0-9_-]+)/)
            const group = grpMatch ? grpMatch[1] : 'default'
            const btns = items.map((it, idx) => {
              const cleanLabel = it.term.replace(/<[^>]+>/g, '').trim()
              return `<button type="button" role="tab" id="${id}-tab-${idx}" aria-controls="${id}-panel-${idx}" aria-selected="${idx === 0}" tabindex="${idx === 0 ? 0 : -1}" data-tab-label="${escapeHtml(cleanLabel)}">${cleanLabel}</button>`
            }).join('')
            const panels = items.map((it, idx) =>
              `<div class="doc-tabpanel" role="tabpanel" id="${id}-panel-${idx}" aria-labelledby="${id}-tab-${idx}"${idx === 0 ? '' : ' hidden'}>${it.body}</div>`
            ).join('')
            return `<div class="doc-tabs" data-tab-group="${group}"><div class="doc-tablist" role="tablist" aria-label="Content variants">${btns}</div>${panels}</div>`
          }
          const cards = items.map((it) => {
            const linkMatch = it.term.match(/^<a\s+([^>]*)>([\s\S]*?)<\/a>$/)
            if (linkMatch) {
              return `<a class="doc-card" ${linkMatch[1]}><strong class="doc-card-title">${linkMatch[2]} <span class="ui-icon icon-arrow-right" aria-hidden="true"></span></strong><span class="doc-card-body">${it.body.replace(/<[^>]+>/g, '').trim()}</span></a>`
            }
            return `<div class="doc-card"><strong class="doc-card-title">${it.term}</strong><div class="doc-card-body">${it.body}</div></div>`
          }).join('')
          return `<div class="doc-card-grid">${cards}</div>`
        }
      )
      out = out.replace(/class="([^"]*\bdita-cond\b[^"]*)"/g, (full, cls) => {
        const tokens = cls.split(/\s+/)
        const kept = []
        const dataAttrs = []
        const badges = []
        for (const t of tokens) {
          if (t.startsWith('dcond-')) {
            const rest = t.slice(6)
            const splitIdx = rest.indexOf('--')
            if (splitIdx > 0) {
              const axis = rest.slice(0, splitIdx)
              const vals = rest.slice(splitIdx + 2).split('_').filter(Boolean)
              dataAttrs.push(`data-cond-${axis}="${vals.join(' ')}"`)
              for (const v of vals) badges.push(`${axis}:${v}`)
            }
          } else if (t.startsWith('dflag--')) {
            kept.push('is-ditaval-flagged')
            dataAttrs.push(`data-ditaval-flag="${t.slice(7).replace(/_/g, ' ')}"`)
          } else {
            kept.push(t)
          }
        }
        const badgeAttr = badges.length ? ` data-cond-badges="${badges.join(',')}"` : ''
        return `class="${kept.join(' ')}"${dataAttrs.length ? ' ' + dataAttrs.join(' ') : ''}${badgeAttr}`
      })
      out = expandEmojiShortcodes(out)
      return out
    }
  }

  const registry = new Registry()
  registry.includeProcessor(AntoraIncludeProcessor)
  registry.inlineMacro(AntoraXrefProcessor, 'xref')
  registry.inlineMacro(DitaKeyrefMacro, 'keyref')
  registry.inlineMacro(DitaTermMacro, 'term')
  registry.inlineMacro(DitaCondMacro, 'cond')
  registry.inlineMacro(BadgeInlineMacro, 'badge')
  registry.inlineMacro(HttpEndpointMacro, 'http')
  registry.inlineMacro(EmojiInlineMacro, 'emoji')
  registry.inlineMacro(AbbrInlineMacro, 'abbr')
  registry.block(new DiagramBlockProcessor('mermaid', 'mermaid'))
  registry.block(new DiagramBlockProcessor('graphviz', 'graphviz'))
  registry.block(new DiagramBlockProcessor('dot', 'graphviz'))
  registry.block(new DiagramBlockProcessor('nomnoml', 'nomnoml'))
  registry.block(new DiagramBlockProcessor('wavedrom', 'wavedrom'))
  registry.block(new DiagramBlockProcessor('chart', 'chart'))
  registry.block(new TreeBlockProcessor('tree'))
  registry.treeProcessor(MarkRichBlocks)
  registry.postprocessor(TransformRichHtml)
  return registry
}

const opts = parseArgs(process.argv.slice(2))
if (opts.attributes.stem === undefined) {
  opts.attributes.stem = 'latexmath'
}
if (opts.version) {
  process.stdout.write(`Asciidoctor.js ${getVersion()} (Hugo-Antora)\n`)
  process.exit(0)
}

const sourceRaw = opts.input === '-'
  ? fs.readFileSync(0, 'utf8')
  : fs.readFileSync(path.resolve(opts.input), 'utf8')

const ditaInfo = loadDitaContext(opts.baseDir, sourceRaw)
const source = expandDitaConrefs(sourceRaw, opts.baseDir, ditaInfo)

const html = await convert(source, {
  standalone: opts.standalone,
  safe: opts.safe,
  base_dir: opts.baseDir,
  attributes: opts.attributes,
  extension_registry: createAntoraRegistry(opts.baseDir, ditaInfo),
})

if (opts.outFile === '-' || opts.outFile === '') {
  process.stdout.write(html)
} else {
  fs.writeFileSync(path.resolve(opts.outFile), html, 'utf8')
}

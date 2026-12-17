export type RichTextAlign = 'left' | 'center' | 'right' | 'justify'

export interface RichMarks {
  bold?: boolean
  italic?: boolean
  underline?: 'single' | 'wave'
  emphasisDot?: boolean
  strike?: boolean
  sup?: boolean
  sub?: boolean
  color?: string
  highlight?: string
}

export type RichRun =
  | { type: 'text'; text: string; marks: RichMarks }
  | { type: 'image'; src: string; alt?: string; width?: number; height?: number }
  | { type: 'break' }

export interface RichParagraphBlock {
  type: 'paragraph'
  align?: RichTextAlign
  indent?: number
  runs: RichRun[]
}

export interface RichTableCell {
  header: boolean
  colspan: number
  rowspan: number
  blocks: RichParagraphBlock[]
}

export interface RichTableRow {
  cells: RichTableCell[]
}

export interface RichTableBlock {
  type: 'table'
  rows: RichTableRow[]
}

export type RichBlock = RichParagraphBlock | RichTableBlock

const RICH_HTML_TAG_RE =
  /<\/?(?:p|div|br|strong|b|em|i|u|s|del|strike|sup|sub|span|mark|img|table|thead|tbody|tfoot|tr|th|td)\b[^>]*>/i

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#DC2626',
  crimson: '#DC143C',
  darkred: '#991B1B',
  blue: '#2563EB',
  darkblue: '#1D4ED8',
  navy: '#1E3A8A',
  green: '#16A34A',
  darkgreen: '#166534',
  lime: '#65A30D',
  yellow: '#FEF08A',
  gold: '#FACC15',
  orange: '#EA580C',
  purple: '#9333EA',
  violet: '#7C3AED',
  magenta: '#DB2777',
  pink: '#EC4899',
  cyan: '#0891B2',
  aqua: '#06B6D4',
  teal: '#0D9488',
  gray: '#6B7280',
  grey: '#6B7280',
  darkgray: '#4B5563',
  lightgray: '#D1D5DB',
  silver: '#CBD5E1',
  brown: '#92400E',
  maroon: '#7F1D1D',
  olive: '#65A30D',
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function toHexByte(n: number): string {
  return clampByte(n).toString(16).padStart(2, '0').toUpperCase()
}

export function normalizeCssColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const value = raw.trim().toLowerCase()
  if (
    !value ||
    value === 'transparent' ||
    value === 'inherit' ||
    value === 'initial' ||
    value === 'unset' ||
    value === 'currentcolor' ||
    value === 'windowtext' ||
    value === 'auto' ||
    value === 'none'
  ) {
    return undefined
  }

  const named = NAMED_COLORS[value]
  if (named) return named

  const hex3 = value.match(/^#([0-9a-f]{3})$/)
  if (hex3?.[1]) {
    const [r, g, b] = hex3[1]
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase()
  }

  const hex6 = value.match(/^#([0-9a-f]{6})$/)
  if (hex6?.[1]) {
    return `#${hex6[1].toUpperCase()}`
  }

  const hex8 = value.match(/^#([0-9a-f]{8})$/)
  if (hex8?.[1]) {
    const alpha = parseInt(hex8[1].slice(6, 8), 16)
    if (alpha === 0) return undefined
    return `#${hex8[1].slice(0, 6).toUpperCase()}`
  }

  const rgbMatch = value.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*(?:\.\d+)?%?))?\s*\)$/,
  )
  if (rgbMatch) {
    const alphaRaw = rgbMatch[4]
    if (alphaRaw !== undefined && alphaRaw !== '') {
      const alpha = alphaRaw.endsWith('%') ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw)
      if (Number.isFinite(alpha) && alpha <= 0.05) return undefined
    }
    const r = Number(rgbMatch[1])
    const g = Number(rgbMatch[2])
    const b = Number(rgbMatch[3])
    if ([r, g, b].every((n) => Number.isFinite(n))) {
      return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`
    }
  }

  return undefined
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = hex.match(/^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/i)
  if (!m?.[1] || !m[2] || !m[3]) return null
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
}

/** Filters out default black/charcoal ink colors from Word/web pastes so theme stays consistent. */
export function isNeutralTextColor(hex: string): boolean {
  const rgb = parseHexRgb(hex)
  if (!rgb) return false
  const [r, g, b] = rgb
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  // Very dark near-neutral black/charcoal
  return max <= 56 && max - min <= 14
}

/** Filters out white/near-white background colors from Word/web pastes. */
export function isNeutralBackgroundColor(hex: string): boolean {
  const rgb = parseHexRgb(hex)
  if (!rgb) return false
  const [r, g, b] = rgb
  return r >= 245 && g >= 245 && b >= 245
}

export function isRichTextHtml(value: string): boolean {
  return RICH_HTML_TAG_RE.test(value)
}

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function parseStyleMap(styleText: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!styleText) return map
  for (const part of styleText.split(';')) {
    const colon = part.indexOf(':')
    if (colon <= 0) continue
    const key = part.slice(0, colon).trim().toLowerCase()
    const val = part
      .slice(colon + 1)
      .replace(/!important\s*$/i, '')
      .trim()
    if (key && val) {
      map.set(key, val)
    }
  }
  return map
}

function parseDimensionAttr(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i)
  if (!m?.[1]) return undefined
  const num = Math.round(Number(m[1]))
  return Number.isFinite(num) && num > 0 && num <= 2000 ? num : undefined
}

function parseSafeImageSrc(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (/^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, '')
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed
  }
  return undefined
}

function detectIndent(el: Element, styles: Map<string, string>): number | undefined {
  const dataIndent = el.getAttribute('data-indent')
  if (dataIndent) {
    const num = Number(dataIndent)
    if (Number.isFinite(num) && num > 0) return 2
  }
  const textIndent = styles.get('text-indent')
  if (!textIndent) return undefined
  const m = textIndent.match(/^(-?\d+(?:\.\d+)?)\s*(em|rem|px|pt|cm|mm|in|gd|ch)?/i)
  if (!m?.[1]) return undefined
  const val = Number(m[1])
  if (!Number.isFinite(val) || val <= 0.4) return undefined
  return 2
}

function detectAlign(el: Element, styles: Map<string, string>): RichTextAlign | undefined {
  const raw = (styles.get('text-align') ?? el.getAttribute('align') ?? '').trim().toLowerCase()
  if (raw === 'center' || raw === 'right' || raw === 'justify') {
    return raw
  }
  return undefined
}

function applyElementMarks(el: Element, inherited: RichMarks): RichMarks {
  const tag = el.tagName.toLowerCase()
  const styles = parseStyleMap(el.getAttribute('style'))
  const className = (el.getAttribute('class') ?? '').toLowerCase()
  const marks: RichMarks = { ...inherited }

  // Bold
  const fontWeight = styles.get('font-weight')?.toLowerCase()
  if (
    tag === 'b' ||
    tag === 'strong' ||
    fontWeight === 'bold' ||
    fontWeight === 'bolder' ||
    (fontWeight && /^\d+$/.test(fontWeight) && Number(fontWeight) >= 600)
  ) {
    marks.bold = true
  } else if (fontWeight === 'normal' || fontWeight === '400') {
    delete marks.bold
  }

  // Italic
  const fontStyle = styles.get('font-style')?.toLowerCase()
  if (tag === 'i' || tag === 'em' || fontStyle === 'italic' || fontStyle === 'oblique') {
    marks.italic = true
  } else if (fontStyle === 'normal') {
    delete marks.italic
  }

  // Strike
  const textDecoration = (
    styles.get('text-decoration') ??
    styles.get('text-decoration-line') ??
    ''
  ).toLowerCase()
  if (
    tag === 's' ||
    tag === 'del' ||
    tag === 'strike' ||
    textDecoration.includes('line-through')
  ) {
    marks.strike = true
  }

  // Wavy underline vs single underline
  const underlineStyle = (
    styles.get('text-decoration-style') ??
    styles.get('text-underline') ??
    styles.get('text-underline-style') ??
    styles.get('mso-text-underline') ??
    ''
  ).toLowerCase()
  const dataUnderline = (el.getAttribute('data-underline') ?? '').toLowerCase()
  const isWave =
    dataUnderline === 'wave' ||
    underlineStyle.includes('wave') ||
    underlineStyle.includes('wavy') ||
    textDecoration.includes('wavy') ||
    className.includes('exam-wavy-underline') ||
    className.includes('wavy')
  if (isWave) {
    marks.underline = 'wave'
  } else if (
    tag === 'u' ||
    dataUnderline === 'single' ||
    textDecoration.includes('underline') ||
    (underlineStyle && underlineStyle !== 'none')
  ) {
    if (marks.underline !== 'wave') {
      marks.underline = 'single'
    }
  } else if (textDecoration === 'none') {
    delete marks.underline
  }

  // Emphasis dot (着重号)
  const emphasisRaw = (
    el.getAttribute('data-emphasis') ??
    styles.get('text-emphasis') ??
    styles.get('-webkit-text-emphasis') ??
    styles.get('text-emphasis-style') ??
    styles.get('-webkit-text-emphasis-style') ??
    styles.get('mso-text-emphasis') ??
    ''
  ).toLowerCase()
  if (
    emphasisRaw === 'dot' ||
    emphasisRaw.includes('dot') ||
    emphasisRaw.includes('circle') ||
    emphasisRaw.includes('sesame') ||
    emphasisRaw.includes('filled') ||
    className.includes('exam-emphasis-dot') ||
    className.includes('emphasis-dot')
  ) {
    if (!emphasisRaw.includes('none')) {
      marks.emphasisDot = true
    }
  } else if (emphasisRaw === 'none') {
    delete marks.emphasisDot
  }

  // Superscript / Subscript
  const verticalAlign = styles.get('vertical-align')?.toLowerCase() ?? ''
  if (tag === 'sup' || verticalAlign === 'super') {
    marks.sup = true
    delete marks.sub
  } else if (tag === 'sub' || verticalAlign === 'sub') {
    marks.sub = true
    delete marks.sup
  }

  // Text color
  const colorRaw = styles.get('color') ?? (tag === 'font' ? el.getAttribute('color') : null)
  const colorHex = normalizeCssColor(colorRaw)
  if (colorHex && !isNeutralTextColor(colorHex)) {
    marks.color = colorHex
  }

  // Highlight / background
  const bgRaw =
    el.getAttribute('data-color') ??
    styles.get('background-color') ??
    styles.get('mso-highlight') ??
    styles.get('background')
  if (tag === 'mark') {
    const markHex = normalizeCssColor(bgRaw)
    marks.highlight = markHex && !isNeutralBackgroundColor(markHex) ? markHex : '#FEF08A'
  } else if (bgRaw) {
    // Only take first color token if shorthand background
    const token = bgRaw.split(/\s+/)[0]
    const bgHex = normalizeCssColor(token)
    if (bgHex && !isNeutralBackgroundColor(bgHex)) {
      marks.highlight = bgHex
    }
  }

  return marks
}

function marksEqual(a: RichMarks, b: RichMarks): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    a.underline === b.underline &&
    Boolean(a.emphasisDot) === Boolean(b.emphasisDot) &&
    Boolean(a.strike) === Boolean(b.strike) &&
    Boolean(a.sup) === Boolean(b.sup) &&
    Boolean(a.sub) === Boolean(b.sub) &&
    a.color === b.color &&
    a.highlight === b.highlight
  )
}

function hasAnyMark(marks: RichMarks): boolean {
  return Boolean(
    marks.bold ||
      marks.italic ||
      marks.underline ||
      marks.emphasisDot ||
      marks.strike ||
      marks.sup ||
      marks.sub ||
      marks.color ||
      marks.highlight,
  )
}

function mergeAdjacentRuns(runs: RichRun[]): RichRun[] {
  const merged: RichRun[] = []
  for (const run of runs) {
    if (run.type === 'text') {
      if (!run.text) continue
      const prev = merged[merged.length - 1]
      if (prev && prev.type === 'text' && marksEqual(prev.marks, run.marks)) {
        prev.text += run.text
      } else {
        merged.push({ type: 'text', text: run.text, marks: { ...run.marks } })
      }
    } else {
      merged.push(run)
    }
  }
  return merged
}

const SKIP_TAGS = new Set([
  'script',
  'style',
  'meta',
  'link',
  'title',
  'head',
  'xml',
  'noscript',
  'iframe',
  'object',
  'embed',
  'svg',
])

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'blockquote',
  'pre',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
])

function extractInlineRuns(
  node: Node,
  marks: RichMarks,
  out: RichRun[],
  allowBreaks = true,
): void {
  if (node.nodeType === 3) {
    // Text node: collapse HTML source newlines/tabs to single spaces while preserving NBSP
    const raw = node.textContent ?? ''
    const cleaned = raw.replace(/\r\n?/g, '\n').replace(/[\n\t]+/g, ' ')
    if (cleaned) {
      out.push({ type: 'text', text: cleaned, marks: { ...marks } })
    }
    return
  }

  if (node.nodeType !== 1) return
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (SKIP_TAGS.has(tag)) return

  if (tag === 'br') {
    if (allowBreaks) {
      out.push({ type: 'break' })
    }
    return
  }

  if (tag === 'img') {
    const src = parseSafeImageSrc(el.getAttribute('src'))
    if (src) {
      const styles = parseStyleMap(el.getAttribute('style'))
      const width =
        parseDimensionAttr(el.getAttribute('width')) ?? parseDimensionAttr(styles.get('width'))
      const height =
        parseDimensionAttr(el.getAttribute('height')) ?? parseDimensionAttr(styles.get('height'))
      const alt = el.getAttribute('alt') ?? undefined
      out.push({ type: 'image', src, alt, width, height })
    }
    return
  }

  const nextMarks = applyElementMarks(el, marks)
  for (let i = 0; i < el.childNodes.length; i += 1) {
    const child = el.childNodes.item(i)
    if (child) {
      extractInlineRuns(child, nextMarks, out, allowBreaks)
    }
  }
}

function parseTableElement(tableEl: Element): RichTableBlock | null {
  const rows: RichTableRow[] = []
  const trElements: Element[] = []

  const collectRows = (parent: Element) => {
    for (let i = 0; i < parent.children.length; i += 1) {
      const child = parent.children.item(i)
      if (!child) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'tr') {
        trElements.push(child)
      } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
        collectRows(child)
      }
    }
  }
  collectRows(tableEl)

  for (const tr of trElements) {
    const cells: RichTableCell[] = []
    for (let i = 0; i < tr.children.length; i += 1) {
      const cellEl = tr.children.item(i)
      if (!cellEl) continue
      const tag = cellEl.tagName.toLowerCase()
      if (tag !== 'td' && tag !== 'th') continue

      const colspanRaw = Number(cellEl.getAttribute('colspan') ?? '1')
      const rowspanRaw = Number(cellEl.getAttribute('rowspan') ?? '1')
      const colspan = Number.isInteger(colspanRaw) && colspanRaw > 1 ? colspanRaw : 1
      const rowspan = Number.isInteger(rowspanRaw) && rowspanRaw > 1 ? rowspanRaw : 1

      const cellBlocks = extractBlocksFromContainer(cellEl, {}, { allowTables: false }).filter(
        (b): b is RichParagraphBlock => b.type === 'paragraph',
      )
      const normalizedCellBlocks: RichParagraphBlock[] =
        cellBlocks.length > 0 ? cellBlocks : [{ type: 'paragraph', runs: [] }]

      cells.push({
        header: tag === 'th',
        colspan,
        rowspan,
        blocks: normalizedCellBlocks,
      })
    }
    if (cells.length > 0) {
      rows.push({ cells })
    }
  }

  return rows.length > 0 ? { type: 'table', rows } : null
}

function hasDirectBlockChild(el: Element): boolean {
  for (let i = 0; i < el.children.length; i += 1) {
    const child = el.children.item(i)
    if (!child) continue
    const tag = child.tagName.toLowerCase()
    if (BLOCK_TAGS.has(tag) || tag === 'table' || tag === 'ul' || tag === 'ol') {
      return true
    }
  }
  return false
}

function extractBlocksFromContainer(
  container: Element,
  inheritedMarks: RichMarks,
  options: { allowTables: boolean },
): RichBlock[] {
  const blocks: RichBlock[] = []
  let pendingRuns: RichRun[] = []

  const flushPending = (align?: RichTextAlign, indent?: number) => {
    const merged = mergeAdjacentRuns(pendingRuns)
    pendingRuns = []
    // Ignore whitespace-only text runs when flushing loose inline nodes between blocks
    const hasContent = merged.some(
      (r) =>
        r.type === 'image' ||
        r.type === 'break' ||
        (r.type === 'text' && r.text.trim().length > 0),
    )
    if (hasContent) {
      blocks.push({
        type: 'paragraph',
        align,
        indent,
        runs: merged,
      })
    }
  }

  for (let i = 0; i < container.childNodes.length; i += 1) {
    const child = container.childNodes.item(i)
    if (!child) continue

    if (child.nodeType === 3) {
      const text = (child.textContent ?? '').replace(/\r\n?/g, '\n').replace(/[\n\t]+/g, ' ')
      if (text) {
        pendingRuns.push({ type: 'text', text, marks: { ...inheritedMarks } })
      }
      continue
    }

    if (child.nodeType !== 1) continue
    const el = child as Element
    const tag = el.tagName.toLowerCase()
    if (SKIP_TAGS.has(tag)) continue

    if (tag === 'table') {
      flushPending()
      if (options.allowTables) {
        const table = parseTableElement(el)
        if (table) blocks.push(table)
      } else {
        // Flatten table cells into text runs when tables aren't allowed
        const runs: RichRun[] = []
        extractInlineRuns(el, inheritedMarks, runs, true)
        if (runs.length > 0) {
          blocks.push({ type: 'paragraph', runs: mergeAdjacentRuns(runs) })
        }
      }
      continue
    }

    if (tag === 'ul' || tag === 'ol') {
      flushPending()
      const nested = extractBlocksFromContainer(el, inheritedMarks, options)
      blocks.push(...nested)
      continue
    }

    if (BLOCK_TAGS.has(tag)) {
      flushPending()
      const styles = parseStyleMap(el.getAttribute('style'))
      const align = detectAlign(el, styles)
      const indent = detectIndent(el, styles)
      const nextMarks = applyElementMarks(el, inheritedMarks)

      if (hasDirectBlockChild(el)) {
        const nested = extractBlocksFromContainer(el, nextMarks, options)
        for (const nb of nested) {
          if (nb.type === 'paragraph') {
            if (!nb.align && align) nb.align = align
            if (!nb.indent && indent) nb.indent = indent
          }
          blocks.push(nb)
        }
      } else {
        const runs: RichRun[] = []
        extractInlineRuns(el, nextMarks, runs, true)
        const merged = mergeAdjacentRuns(runs)
        blocks.push({
          type: 'paragraph',
          align,
          indent,
          runs: merged,
        })
      }
      continue
    }

    // Inline element
    extractInlineRuns(el, inheritedMarks, pendingRuns, true)
  }

  flushPending()
  return blocks
}

function parsePlainTextToBlocks(text: string): RichParagraphBlock[] {
  const normalized = text.replace(/\r\n?/g, '\n')
  if (!normalized) return []
  return normalized.split('\n').map((line) => ({
    type: 'paragraph',
    runs: line ? [{ type: 'text', text: line, marks: {} }] : [],
  }))
}

export function parseRichTextBlocks(value: string): RichBlock[] {
  if (!value) return []
  if (!isRichTextHtml(value)) {
    return parsePlainTextToBlocks(value)
  }

  if (typeof DOMParser === 'undefined') {
    return parsePlainTextToBlocks(value.replace(/<[^>]+>/g, ''))
  }

  const parser = new DOMParser()
  const doc = parser.parseFromString(`<!DOCTYPE html><html><body>${value}</body></html>`, 'text/html')
  const blocks = extractBlocksFromContainer(doc.body, {}, { allowTables: true })
  return blocks
}

export function serializeRunToHtml(run: RichRun): string {
  if (run.type === 'break') return '<br>'
  if (run.type === 'image') {
    const attrs: string[] = [`src="${escapeHtmlText(run.src)}"`]
    if (run.alt) attrs.push(`alt="${escapeHtmlText(run.alt)}"`)
    if (run.width) attrs.push(`width="${run.width}"`)
    if (run.height) attrs.push(`height="${run.height}"`)
    return `<img ${attrs.join(' ')}>`
  }

  let html = escapeHtmlText(run.text)
  const m = run.marks
  if (m.sup) html = `<sup>${html}</sup>`
  if (m.sub) html = `<sub>${html}</sub>`
  if (m.emphasisDot) html = `<span data-emphasis="dot" class="exam-emphasis-dot">${html}</span>`
  if (m.underline === 'wave') {
    html = `<span data-underline="wave" class="exam-wavy-underline">${html}</span>`
  } else if (m.underline === 'single') {
    html = `<u>${html}</u>`
  }
  if (m.strike) html = `<s>${html}</s>`
  if (m.italic) html = `<em>${html}</em>`
  if (m.bold) html = `<strong>${html}</strong>`
  if (m.color) html = `<span style="color: ${m.color}">${html}</span>`
  if (m.highlight) {
    html = `<mark data-color="${m.highlight}" style="background-color: ${m.highlight}">${html}</mark>`
  }
  return html
}

export function serializeRunsToHtml(runs: RichRun[]): string {
  return runs.map(serializeRunToHtml).join('')
}

function serializeParagraphToHtml(block: RichParagraphBlock): string {
  const styles: string[] = []
  const attrs: string[] = []
  if (block.align && block.align !== 'left') {
    styles.push(`text-align: ${block.align}`)
  }
  if (block.indent && block.indent > 0) {
    attrs.push(`data-indent="${block.indent}"`)
    styles.push(`text-indent: ${block.indent}em`)
  }
  if (styles.length > 0) {
    attrs.push(`style="${styles.join('; ')}"`)
  }
  const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
  const inner = serializeRunsToHtml(block.runs)
  return `<p${attrStr}>${inner}</p>`
}

export function serializeTableToHtml(table: RichTableBlock): string {
  const rowsHtml = table.rows
    .map((row) => {
      const cellsHtml = row.cells
        .map((cell) => {
          const tag = cell.header ? 'th' : 'td'
          const attrs: string[] = []
          if (cell.colspan > 1) attrs.push(`colspan="${cell.colspan}"`)
          if (cell.rowspan > 1) attrs.push(`rowspan="${cell.rowspan}"`)
          const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
          const inner = cell.blocks.map(serializeParagraphToHtml).join('')
          return `<${tag}${attrStr}>${inner}</${tag}>`
        })
        .join('')
      return `<tr>${cellsHtml}</tr>`
    })
    .join('')
  return `<table><tbody>${rowsHtml}</tbody></table>`
}

export function blocksHaveFormatting(blocks: RichBlock[]): boolean {
  for (const block of blocks) {
    if (block.type === 'table') return true
    if (block.align && block.align !== 'left') return true
    if (block.indent && block.indent > 0) return true
    for (const run of block.runs) {
      if (run.type === 'image') return true
      if (run.type === 'text' && hasAnyMark(run.marks)) return true
    }
  }
  return false
}

export function runsToPlainText(runs: RichRun[]): string {
  let out = ''
  for (const run of runs) {
    if (run.type === 'text') out += run.text
    else if (run.type === 'break') out += '\n'
    else if (run.type === 'image') out += run.alt ? `[图片:${run.alt}]` : ''
  }
  return out
}

export function richBlocksToPlainText(blocks: RichBlock[]): string {
  const lines: string[] = []
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      lines.push(runsToPlainText(block.runs))
    } else {
      for (const row of block.rows) {
        const cellTexts = row.cells.map((cell) =>
          cell.blocks.map((p) => runsToPlainText(p.runs)).join(' '),
        )
        lines.push(cellTexts.join('\t'))
      }
    }
  }
  return lines.join('\n')
}

export function richBlocksToHtml(
  blocks: RichBlock[],
  options: { preferPlainText?: boolean; singleLine?: boolean } = {},
): string {
  const { preferPlainText = true, singleLine = false } = options
  if (blocks.length === 0) return ''

  if (singleLine) {
    const flatRuns: RichRun[] = []
    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i]
      if (!block) continue
      if (i > 0) {
        flatRuns.push({ type: 'text', text: ' ', marks: {} })
      }
      if (block.type === 'paragraph') {
        for (const run of block.runs) {
          if (run.type === 'break') {
            flatRuns.push({ type: 'text', text: ' ', marks: {} })
          } else {
            flatRuns.push(run)
          }
        }
      } else {
        flatRuns.push({ type: 'text', text: richBlocksToPlainText([block]), marks: {} })
      }
    }
    const merged = mergeAdjacentRuns(flatRuns)
    const singleBlock: RichParagraphBlock = { type: 'paragraph', runs: merged }
    if (preferPlainText && !blocksHaveFormatting([singleBlock])) {
      return runsToPlainText(merged).trim()
    }
    return serializeParagraphToHtml(singleBlock)
  }

  if (preferPlainText && !blocksHaveFormatting(blocks)) {
    return richBlocksToPlainText(blocks)
  }

  return blocks
    .map((block) =>
      block.type === 'table' ? serializeTableToHtml(block) : serializeParagraphToHtml(block),
    )
    .join('')
}

/**
 * Cleans Word / WPS / web-copied HTML into safe semantic exam HTML:
 * drops foreign font-family / font-size / layout noise while keeping
 * wavy underline, emphasis dot, underline, bold, italic, strike, sup/sub,
 * semantic colors/highlights, alignment, first-line indent, images, and tables.
 */
export function sanitizeExamHtml(
  rawHtml: string,
  options: { singleLine?: boolean; preferPlainText?: boolean } = {},
): string {
  if (!rawHtml) return ''
  if (typeof DOMParser === 'undefined') {
    return rawHtml.replace(/<[^>]+>/g, '')
  }

  // Strip Word conditional comments like <!--[if gte mso 9]>...<![endif]-->
  const strippedComments = rawHtml.replace(/<!--[\s\S]*?-->/g, '')
  const parser = new DOMParser()
  const doc = parser.parseFromString(
    `<!DOCTYPE html><html><body>${strippedComments}</body></html>`,
    'text/html',
  )
  const blocks = extractBlocksFromContainer(doc.body, {}, { allowTables: !options.singleLine })
  return richBlocksToHtml(blocks, {
    preferPlainText: options.preferPlainText ?? true,
    singleLine: options.singleLine ?? false,
  })
}

/**
 * Converts a stored value (plain text or whitelisted HTML) into HTML suitable for
 * loading into Tiptap's `setContent`.
 */
export function examValueToEditorHtml(value: string): string {
  if (!value) return '<p></p>'
  if (isRichTextHtml(value)) {
    return value
  }
  const blocks = parsePlainTextToBlocks(value)
  return blocks.map(serializeParagraphToHtml).join('') || '<p></p>'
}

export function richTextToPlainText(value: string): string {
  if (!value) return ''
  if (!isRichTextHtml(value)) return value
  const blocks = parseRichTextBlocks(value)
  return richBlocksToPlainText(blocks)
}

export function hasRichContent(value: string): boolean {
  if (!value) return false
  if (!isRichTextHtml(value)) return value.trim().length > 0
  const blocks = parseRichTextBlocks(value)
  for (const block of blocks) {
    if (block.type === 'table') return true
    for (const run of block.runs) {
      if (run.type === 'image') return true
      if (run.type === 'text' && run.text.trim().length > 0) return true
    }
  }
  return false
}

export function trimRichParagraphBlocks(blocks: RichBlock[]): RichBlock[] {
  const result = [...blocks]
  const isBlankBlock = (b: RichBlock): boolean => {
    if (b.type === 'table') return false
    return !b.runs.some(
      (r) => r.type === 'image' || (r.type === 'text' && r.text.trim().length > 0),
    )
  }
  while (result.length > 0 && result[0] && isBlankBlock(result[0])) {
    result.shift()
  }
  while (result.length > 0 && result[result.length - 1] && isBlankBlock(result[result.length - 1]!)) {
    result.pop()
  }
  return result
}

/**
 * Splits a multi-paragraph pasted HTML document into top-level lines/blocks,
 * returning both plain text (for structural exam parsing) and preserved rich HTML.
 */
export function splitRichHtmlToLines(
  rawHtml: string,
  options: { preserveBlankLines?: boolean } = {},
): Array<{ plainText: string; richValue: string; isTable: boolean }> {
  const { preserveBlankLines = false } = options
  if (!rawHtml) return []
  const strippedComments = rawHtml.replace(/<!--[\s\S]*?-->/g, '')
  if (typeof DOMParser === 'undefined') {
    const fallback = strippedComments
      .replace(/<[^>]+>/g, '')
      .split(/\r\n?|\n/)
      .map((line) => ({ plainText: line.trim(), richValue: line.trim(), isTable: false }))
    return preserveBlankLines ? fallback : fallback.filter((item) => item.plainText.length > 0)
  }

  const parser = new DOMParser()
  const doc = parser.parseFromString(
    `<!DOCTYPE html><html><body>${strippedComments}</body></html>`,
    'text/html',
  )
  const blocks = extractBlocksFromContainer(doc.body, {}, { allowTables: true })
  const lines: Array<{ plainText: string; richValue: string; isTable: boolean }> = []

  for (const block of blocks) {
    if (block.type === 'table') {
      const plainText = richBlocksToPlainText([block]).trim()
      const richValue = serializeTableToHtml(block)
      lines.push({ plainText: plainText || '[表格]', richValue, isTable: true })
      continue
    }

    // Split paragraph by explicit <br> into sub-lines while keeping alignment/indent on first line
    const subRunGroups: RichRun[][] = [[]]
    for (const run of block.runs) {
      if (run.type === 'break') {
        subRunGroups.push([])
      } else {
        subRunGroups[subRunGroups.length - 1]?.push(run)
      }
    }

    let emittedInBlock = 0
    for (let idx = 0; idx < subRunGroups.length; idx += 1) {
      const runs = subRunGroups[idx] ?? []
      const hasMedia = runs.some((r) => r.type === 'image')
      const plainText = runsToPlainText(runs).trim()
      if (!plainText && !hasMedia) {
        if (preserveBlankLines && emittedInBlock > 0 && idx < subRunGroups.length - 1) {
          lines.push({ plainText: '', richValue: '', isTable: false })
        }
        continue
      }
      const subBlock: RichParagraphBlock = {
        type: 'paragraph',
        align: idx === 0 ? block.align : undefined,
        indent: idx === 0 ? block.indent : undefined,
        runs,
      }
      const richValue = richBlocksToHtml([subBlock], { preferPlainText: true })
      lines.push({ plainText: plainText || '[图片]', richValue, isTable: false })
      emittedInBlock += 1
    }

    if (preserveBlankLines && emittedInBlock === 0) {
      lines.push({ plainText: '', richValue: '', isTable: false })
    }
  }

  return lines
}

/**
 * Strips a leading structural prefix (like "1." or "A.") from a rich paragraph value
 * while preserving all inline formatting on the remaining content.
 */
export function stripLeadingPrefixFromRichValue(value: string, prefixLength: number): string {
  if (prefixLength <= 0 || !value) return value
  if (!isRichTextHtml(value)) {
    return value.slice(prefixLength).trimStart()
  }

  const blocks = parseRichTextBlocks(value)
  let remaining = prefixLength
  let trimLeadingSpaces = true

  for (const block of blocks) {
    if (block.type !== 'paragraph') break
    const nextRuns: RichRun[] = []
    for (const run of block.runs) {
      if (run.type !== 'text') {
        trimLeadingSpaces = false
        nextRuns.push(run)
        continue
      }
      let text = run.text
      if (remaining > 0) {
        if (text.length <= remaining) {
          remaining -= text.length
          continue
        }
        text = text.slice(remaining)
        remaining = 0
      }
      if (trimLeadingSpaces) {
        text = text.replace(/^\s+/, '')
        if (text.length > 0) {
          trimLeadingSpaces = false
        }
      }
      if (text.length > 0) {
        nextRuns.push({ ...run, text })
      }
    }
    block.runs = nextRuns
    break
  }

  return richBlocksToHtml(blocks, { preferPlainText: true })
}

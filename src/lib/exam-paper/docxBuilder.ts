import {
  buildRenderedParagraphs,
  prepareExamDocumentForExport,
  type ExamExportOptions,
  type RenderedParagraph,
} from './render'
import type { RichMarks, RichRun, RichTableBlock, RichTextAlign } from './richText'
import type { ExamDocument } from './types'
import { createZipBytes } from './zip'

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture'

export const EXAM_STATE_XML_PATH = 'customXml/item1.xml'
export const EXAM_STATE_NS = 'urn:tools:exam-paper:state:v1'

export function computeExamBodyTextHash(rawText: string): string {
  const normalized = rawText.replace(/\s+/g, '')
  let hash = 0x811c9dc5
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

const EMU_PER_PX = 9525
const MAX_IMAGE_WIDTH_PX = 480
const TABLE_TOTAL_WIDTH_DXA = 8306 // 11906 (A4) - 1800*2 (margins)

interface DocxMediaItem {
  rId: string
  filename: string
  ext: string
  mime: string
  bytes: Uint8Array
}

interface DocxMediaContext {
  images: DocxMediaItem[]
  nextDocPrId: number
  textChunks: string[]
}

function stripIllegalXmlChars(input: string): string {
  let result = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    const isAllowed =
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    if (isAllowed) {
      result += input[i] ?? ''
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        result += (input[i] ?? '') + (input[i + 1] ?? '')
        i += 1
      }
    }
  }
  return result
}

export function escapeXml(text: string): string {
  return stripIllegalXmlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function decodeBase64Bytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }
  return new Uint8Array(0)
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16, false)
    const height = view.getUint32(20, false)
    if (width > 0 && height > 0) return { width, height }
  }
  return null
}

function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break
    const marker = bytes[offset + 1] ?? 0
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0)
      const width = ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0)
      if (width > 0 && height > 0) return { width, height }
      return null
    }
    const segLen = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)
    if (segLen < 2) break
    offset += 2 + segLen
  }
  return null
}

function registerDataUrlImage(
  src: string,
  media: DocxMediaContext,
  explicitWidth?: number,
  explicitHeight?: number,
): { rId: string; docPrId: number; cx: number; cy: number; name: string } | null {
  const match = src.match(/^data:image\/(png|jpe?g|gif|webp|bmp);base64,([a-z0-9+/=]+)$/i)
  if (!match?.[1] || !match[2]) return null
  const rawSubtype = match[1].toLowerCase()
  const ext = rawSubtype === 'jpeg' ? 'jpg' : rawSubtype
  const mime = rawSubtype === 'jpg' ? 'image/jpeg' : `image/${rawSubtype}`
  const bytes = decodeBase64Bytes(match[2])
  if (bytes.length === 0) return null

  const index = media.images.length + 1
  const rId = `rId${3 + index}`
  const filename = `image${index}.${ext}`
  media.images.push({ rId, filename, ext, mime, bytes })

  const intrinsic =
    ext === 'png'
      ? readPngDimensions(bytes)
      : ext === 'jpg'
        ? readJpegDimensions(bytes)
        : null

  let widthPx = explicitWidth ?? intrinsic?.width ?? 240
  let heightPx = explicitHeight ?? intrinsic?.height ?? 160

  if (explicitWidth && !explicitHeight && intrinsic) {
    heightPx = Math.round((explicitWidth * intrinsic.height) / intrinsic.width)
  } else if (!explicitWidth && explicitHeight && intrinsic) {
    widthPx = Math.round((explicitHeight * intrinsic.width) / intrinsic.height)
  }

  if (widthPx > MAX_IMAGE_WIDTH_PX) {
    const ratio = MAX_IMAGE_WIDTH_PX / widthPx
    widthPx = MAX_IMAGE_WIDTH_PX
    heightPx = Math.max(16, Math.round(heightPx * ratio))
  }

  const docPrId = media.nextDocPrId
  media.nextDocPrId += 1

  return {
    rId,
    docPrId,
    cx: Math.round(widthPx * EMU_PER_PX),
    cy: Math.round(heightPx * EMU_PER_PX),
    name: filename,
  }
}

function buildDrawingRunXml(
  src: string,
  alt: string | undefined,
  width: number | undefined,
  height: number | undefined,
  media: DocxMediaContext,
): string {
  const registered = registerDataUrlImage(src, media, width, height)
  if (!registered) {
    const fallbackText = alt ? `[图片:${alt}]` : '[图片]'
    return buildRunXml(fallbackText, buildBodyRPrXml({}), media)
  }

  const safeAlt = escapeXml(alt || registered.name)
  return (
    '<w:r><w:drawing>' +
    `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${registered.cx}" cy="${registered.cy}"/>` +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
    `<wp:docPr id="${registered.docPrId}" name="${escapeXml(registered.name)}" descr="${safeAlt}"/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic>' +
    `<pic:nvPicPr><pic:cNvPr id="${registered.docPrId}" name="${escapeXml(registered.name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${registered.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${registered.cx}" cy="${registered.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic>' +
    '</a:graphicData></a:graphic>' +
    '</wp:inline></w:drawing></w:r>'
  )
}

function buildBodyRPrXml(marks: RichMarks, forceBold = false): string {
  const parts: string[] = [
    '<w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:hint="eastAsia"/>',
  ]
  if (marks.bold || forceBold) {
    parts.push('<w:b/><w:bCs/>')
  }
  if (marks.italic) {
    parts.push('<w:i/><w:iCs/>')
  }
  if (marks.strike) {
    parts.push('<w:strike/>')
  }
  const colorHex = marks.color ? marks.color.replace(/^#/, '').toUpperCase() : '000000'
  parts.push(`<w:color w:val="${colorHex}"/>`)
  parts.push('<w:sz w:val="21"/><w:szCs w:val="21"/>')

  if (marks.underline === 'wave') {
    parts.push('<w:u w:val="wave"/>')
  } else if (marks.underline === 'single') {
    parts.push('<w:u w:val="single"/>')
  }
  if (marks.emphasisDot) {
    parts.push('<w:em w:val="dot"/>')
  }
  if (marks.highlight) {
    const fillHex = marks.highlight.replace(/^#/, '').toUpperCase()
    parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${fillHex}"/>`)
  }
  if (marks.sup) {
    parts.push('<w:vertAlign w:val="superscript"/>')
  } else if (marks.sub) {
    parts.push('<w:vertAlign w:val="subscript"/>')
  }

  return `<w:rPr>${parts.join('')}</w:rPr>`
}

function buildRunXml(text: string, rPrXml: string, media?: DocxMediaContext): string {
  const clean = stripIllegalXmlChars(text)
  if (media) {
    media.textChunks.push(clean)
  }
  return `<w:r>${rPrXml}<w:t xml:space="preserve">${escapeXml(clean)}</w:t></w:r>`
}

function renderRichRunsXml(
  runs: RichRun[],
  media: DocxMediaContext,
  forceBold = false,
): string {
  return runs
    .map((run) => {
      if (run.type === 'break') {
        return '<w:r><w:br/></w:r>'
      }
      if (run.type === 'image') {
        return buildDrawingRunXml(run.src, run.alt, run.width, run.height, media)
      }
      return buildRunXml(run.text, buildBodyRPrXml(run.marks, forceBold), media)
    })
    .join('')
}

function alignToWordJc(align: RichTextAlign | undefined): string {
  if (align === 'center') return '<w:jc w:val="center"/>'
  if (align === 'right') return '<w:jc w:val="right"/>'
  if (align === 'justify') return '<w:jc w:val="both"/>'
  if (align === 'left') return '<w:jc w:val="left"/>'
  return ''
}

function renderTableXml(table: RichTableBlock, media: DocxMediaContext): string {
  const maxCols = Math.max(
    1,
    ...table.rows.map((row) => row.cells.reduce((sum, cell) => sum + cell.colspan, 0)),
  )
  const colWidth = Math.max(600, Math.floor(TABLE_TOTAL_WIDTH_DXA / maxCols))
  const tblGrid = Array.from({ length: maxCols })
    .map(() => `<w:gridCol w:w="${colWidth}"/>`)
    .join('')

  const tblPr =
    '<w:tblPr>' +
    `<w:tblW w:w="${TABLE_TOTAL_WIDTH_DXA}" w:type="dxa"/>` +
    '<w:tblBorders>' +
    '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '<w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '<w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
    '</w:tblBorders>' +
    '<w:tblCellMar>' +
    '<w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/>' +
    '<w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/>' +
    '</w:tblCellMar>' +
    '</w:tblPr>'

  // Track active rowspans per visual column index
  const activeRowspans = new Map<number, number>()
  const rowsXml = table.rows
    .map((row) => {
      const cellXmlParts: string[] = []
      let colIdx = 0

      const emitContinuationCells = () => {
        while ((activeRowspans.get(colIdx) ?? 0) > 0) {
          const rem = (activeRowspans.get(colIdx) ?? 1) - 1
          if (rem <= 0) activeRowspans.delete(colIdx)
          else activeRowspans.set(colIdx, rem)
          cellXmlParts.push(
            `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>`,
          )
          colIdx += 1
        }
      }

      for (const cell of row.cells) {
        emitContinuationCells()
        const spanWidth = colWidth * cell.colspan
        const tcPrParts: string[] = [`<w:tcW w:w="${spanWidth}" w:type="dxa"/>`]
        if (cell.colspan > 1) {
          tcPrParts.push(`<w:gridSpan w:val="${cell.colspan}"/>`)
        }
        if (cell.rowspan > 1) {
          tcPrParts.push('<w:vMerge w:val="restart"/>')
          for (let c = 0; c < cell.colspan; c += 1) {
            activeRowspans.set(colIdx + c, cell.rowspan - 1)
          }
        }
        if (cell.header) {
          tcPrParts.push('<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>')
        }
        tcPrParts.push('<w:vAlign w:val="center"/>')

        const cellParagraphsXml = cell.blocks
          .map((p) => {
            const jc = alignToWordJc(p.align)
            const runsXml = renderRichRunsXml(p.runs, media, cell.header)
            return `<w:p><w:pPr>${jc}<w:spacing w:line="280" w:lineRule="auto"/></w:pPr>${runsXml}</w:p>`
          })
          .join('')

        cellXmlParts.push(
          `<w:tc><w:tcPr>${tcPrParts.join('')}</w:tcPr>${cellParagraphsXml || '<w:p/>'}</w:tc>`,
        )
        colIdx += cell.colspan
      }
      emitContinuationCells()

      return `<w:tr>${cellXmlParts.join('')}</w:tr>`
    })
    .join('')

  return `<w:tbl>${tblPr}<w:tblGrid>${tblGrid}</w:tblGrid>${rowsXml}</w:tbl>`
}

function renderParagraphXml(paragraph: RenderedParagraph, media: DocxMediaContext): string {
  if (paragraph.richTable) {
    return renderTableXml(paragraph.richTable, media)
  }

  if (paragraph.role === 'title') {
    const rPr =
      '<w:rPr><w:rFonts w:ascii="宋体" w:eastAsia="宋体" w:hAnsi="宋体" w:cs="宋体" w:hint="eastAsia"/><w:b/><w:color w:val="000000"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>'
    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:line="360" w:lineRule="auto"/>${rPr}</w:pPr>${buildRunXml(paragraph.text, rPr, media)}</w:p>`
  }

  if (paragraph.role === 'section-header') {
    const rPr =
      '<w:rPr><w:rFonts w:ascii="宋体" w:eastAsia="宋体" w:hAnsi="宋体" w:cs="宋体" w:hint="eastAsia"/><w:b/><w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>'
    return `<w:p><w:pPr><w:jc w:val="left"/><w:spacing w:line="360" w:lineRule="auto"/>${rPr}</w:pPr>${buildRunXml(paragraph.text, rPr, media)}</w:p>`
  }

  if (paragraph.role === 'group-delimiter') {
    const rPr =
      '<w:rPr><w:rFonts w:ascii="宋体" w:eastAsia="宋体" w:hAnsi="宋体" w:cs="宋体" w:hint="eastAsia"/><w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>'
    return `<w:p><w:pPr><w:jc w:val="left"/><w:spacing w:line="360" w:lineRule="auto"/>${rPr}</w:pPr>${buildRunXml(paragraph.text, rPr, media)}</w:p>`
  }

  const bodyRPr =
    '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:hint="eastAsia"/><w:color w:val="000000"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>'

  const jcXml = alignToWordJc(paragraph.richAlign)
  const indXml =
    paragraph.richIndent && paragraph.richIndent > 0 && paragraph.prefix === undefined
      ? '<w:ind w:firstLineChars="200" w:firstLine="420"/>'
      : ''

  let runsXml: string
  if (paragraph.richRuns) {
    const prefixXml = paragraph.prefix ? buildRunXml(paragraph.prefix, bodyRPr, media) : ''
    runsXml = `${prefixXml}${renderRichRunsXml(paragraph.richRuns, media)}`
  } else {
    runsXml = buildRunXml(paragraph.text, bodyRPr, media)
  }

  return `<w:p><w:pPr><w:pStyle w:val="DefaultParagraph"/>${jcXml}${indXml}<w:spacing w:line="360" w:lineRule="auto"/>${bodyRPr}</w:pPr>${runsXml}</w:p>`
}

function buildExamDocumentXmlWithMedia(doc: ExamDocument): {
  documentXml: string
  media: DocxMediaContext
  bodyHash: string
} {
  const media: DocxMediaContext = { images: [], nextDocPrId: 1, textChunks: [] }
  const paragraphs = buildRenderedParagraphs(doc)
  const bodyContent = paragraphs.map((p) => renderParagraphXml(p, media)).join('')
  const sectPr =
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425"/><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>'

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}">` +
    `<w:body>${bodyContent}${sectPr}</w:body>` +
    '</w:document>'

  const bodyHash = computeExamBodyTextHash(media.textChunks.join(''))
  return { documentXml, media, bodyHash }
}

function buildExamStateCustomXml(doc: ExamDocument, bodyHash: string): string {
  const jsonPayload = JSON.stringify(doc)
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<examPaperState xmlns="${EXAM_STATE_NS}" version="1" bodyHash="${bodyHash}">` +
    escapeXml(jsonPayload) +
    '</examPaperState>'
  )
}

export function buildExamDocumentXml(doc: ExamDocument): string {
  return buildExamDocumentXmlWithMedia(doc).documentXml
}

function buildContentTypesXml(images: DocxMediaItem[]): string {
  const extraDefaults = new Map<string, string>()
  for (const img of images) {
    extraDefaults.set(img.ext, img.mime)
  }
  const imageDefaultsXml = Array.from(extraDefaults.entries())
    .map(([ext, mime]) => `<Default Extension="${ext}" ContentType="${mime}"/>`)
    .join('')

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    imageDefaultsXml +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
    '<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>'
  )
}

function buildRootRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>'
  )
}

function buildDocumentRelsXml(images: DocxMediaItem[]): string {
  const imageRelsXml = images
    .map(
      (img) =>
        `<Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.filename}"/>`,
    )
    .join('')

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>' +
    '<Relationship Id="rIdExamState" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item1.xml"/>' +
    imageRelsXml +
    '</Relationships>'
  )
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:styles xmlns:w="${W_NS}">` +
    '<w:docDefaults>' +
    '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault/>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="a">' +
    '<w:name w:val="Normal"/>' +
    '<w:qFormat/>' +
    '<w:pPr><w:widowControl w:val="0"/><w:jc w:val="both"/></w:pPr>' +
    '<w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="宋体" w:hAnsi="Calibri" w:cs="Times New Roman"/><w:kern w:val="2"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>' +
    '</w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="a0">' +
    '<w:name w:val="Default Paragraph Font"/>' +
    '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/>' +
    '</w:style>' +
    '<w:style w:type="paragraph" w:customStyle="1" w:styleId="DefaultParagraph">' +
    '<w:name w:val="DefaultParagraph"/>' +
    '<w:basedOn w:val="a"/>' +
    '<w:qFormat/>' +
    '<w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>' +
    '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:kern w:val="2"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>' +
    '</w:style>' +
    '</w:styles>'
  )
}

function buildSettingsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:settings xmlns:w="${W_NS}">` +
    '<w:bordersDoNotSurroundHeader/>' +
    '<w:bordersDoNotSurroundFooter/>' +
    '<w:defaultTabStop w:val="420"/>' +
    '<w:drawingGridVerticalSpacing w:val="156"/>' +
    '<w:characterSpacingControl w:val="compressPunctuation"/>' +
    '<w:compat>' +
    '<w:spaceForUL/>' +
    '<w:balanceSingleByteDoubleByteWidth/>' +
    '<w:doNotLeaveBackslashAlone/>' +
    '<w:ulTrailSpace/>' +
    '<w:doNotExpandShiftReturn/>' +
    '<w:adjustLineHeightInTable/>' +
    '<w:useFELayout/>' +
    '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="14"/>' +
    '</w:compat>' +
    '</w:settings>'
  )
}

function buildFontTableXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:fonts xmlns:w="${W_NS}">` +
    '<w:font w:name="Times New Roman"><w:charset w:val="00"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>' +
    '<w:font w:name="宋体"><w:altName w:val="SimSun"/><w:charset w:val="86"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font>' +
    '<w:font w:name="Calibri"><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>' +
    '</w:fonts>'
  )
}

function buildCorePropsXml(title: string, now: Date): string {
  const iso = now.toISOString()
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(title || '试卷')}</dc:title>` +
    '<dc:creator>Tools Exam Generator</dc:creator>' +
    '<cp:revision>1</cp:revision>' +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
    '</cp:coreProperties>'
  )
}

function buildAppPropsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    '<Application>Microsoft Office Word</Application>' +
    '<AppVersion>16.0000</AppVersion>' +
    '</Properties>'
  )
}

export function buildExamDocxBytes(doc: ExamDocument, now = new Date()): Uint8Array {
  const { documentXml, media, bodyHash } = buildExamDocumentXmlWithMedia(doc)
  const zipEntries: Array<{ name: string; data: string | Uint8Array }> = [
    { name: '[Content_Types].xml', data: buildContentTypesXml(media.images) },
    { name: '_rels/.rels', data: buildRootRelsXml() },
    { name: 'word/_rels/document.xml.rels', data: buildDocumentRelsXml(media.images) },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: buildStylesXml() },
    { name: 'word/settings.xml', data: buildSettingsXml() },
    { name: 'word/fontTable.xml', data: buildFontTableXml() },
    { name: EXAM_STATE_XML_PATH, data: buildExamStateCustomXml(doc, bodyHash) },
    { name: 'docProps/core.xml', data: buildCorePropsXml(doc.title, now) },
    { name: 'docProps/app.xml', data: buildAppPropsXml() },
    ...media.images.map((img) => ({
      name: `word/media/${img.filename}`,
      data: img.bytes,
    })),
  ]

  return createZipBytes(zipEntries, now)
}

export function buildExamDocxBlob(doc: ExamDocument, now = new Date()): Blob {
  const bytes = buildExamDocxBytes(doc, now)
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return new Blob([buffer], { type: DOCX_MIME_TYPE })
}

export function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[._]+|[._]+$/g, '')
  return cleaned || '试卷'
}

export interface DownloadDocxOptions extends ExamExportOptions {
  filenameSuffix?: string
}

export function downloadDocxFile(doc: ExamDocument, options: DownloadDocxOptions = {}): string {
  const prepared = prepareExamDocumentForExport(doc, options)
  const suffix = options.filenameSuffix ?? ''
  const filename = `${sanitizeFilename(prepared.title)}${suffix}.docx`
  const blob = buildExamDocxBlob(prepared)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}

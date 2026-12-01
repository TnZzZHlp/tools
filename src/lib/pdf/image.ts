export const DEFAULT_DPI = 150
export const MIN_DPI = 36
export const MAX_DPI = 600
export const IMAGE_FORMATS = ['PNG', 'JPEG', 'WebP'] as const

export type PdfImageFormat = (typeof IMAGE_FORMATS)[number]

export interface ImageSize {
  width: number
  height: number
}

export interface PdfImageOptions {
  dpi: number
  format: PdfImageFormat
  quality: number
}

export const imageMimeTypes: Record<PdfImageFormat, string> = {
  PNG: 'image/png',
  JPEG: 'image/jpeg',
  WebP: 'image/webp',
}

const extensions: Record<PdfImageFormat, string> = {
  PNG: 'png',
  JPEG: 'jpg',
  WebP: 'webp',
}

export function parseDpi(value: string | number): number | null {
  const dpi = Number(value)
  return Number.isInteger(dpi) && dpi >= MIN_DPI && dpi <= MAX_DPI ? dpi : null
}

export function dpiToScale(dpi: number): number {
  return dpi / 72
}

function ceilPixels(value: number): number {
  return Math.ceil(value - Number.EPSILON * value)
}

export function scaledSize({ width, height }: ImageSize, scale: number): ImageSize {
  return { width: ceilPixels(width * scale), height: ceilPixels(height * scale) }
}

export function outputSize(size: ImageSize, dpi: number): ImageSize {
  return scaledSize(size, dpiToScale(dpi))
}

export function sizeLabel(size: ImageSize): string {
  return `${size.width} × ${size.height} px`
}

export function canRenderImage({ width, height }: ImageSize): boolean {
  return width > 0 && height > 0 && Math.max(width, height) <= 16384 && width * height <= 40_000_000
}

function pdfBaseName(filename: string): string {
  return (
    filename
      .replace(/\.pdf$/i, '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim() || 'pdf'
  )
}

function pageSuffix(page: number, format: PdfImageFormat): string {
  return `${String(page).padStart(3, '0')}.${extensions[format]}`
}

export function imageFilename(
  filename: string,
  page: number,
  { dpi, format }: PdfImageOptions,
): string {
  return `${pdfBaseName(filename)}-p${String(page).padStart(3, '0')}-${dpi}dpi.${extensions[format]}`
}

export function archiveEntryName(page: number, format: PdfImageFormat): string {
  return `page-${pageSuffix(page, format)}`
}

export function archiveFilename(filename: string, dpi: number): string {
  return `${pdfBaseName(filename)}-${dpi}dpi.zip`
}

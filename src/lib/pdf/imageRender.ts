import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import {
  canRenderImage,
  dpiToScale,
  imageMimeTypes,
  scaledSize,
  type PdfImageOptions,
} from './image'

export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

export async function renderPdfCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const viewport = page.getViewport({ scale })
  const { width, height } = scaledSize(page.getViewport({ scale: 1 }), scale)
  if (!canRenderImage({ width, height })) {
    throw new Error('页面像素尺寸超出画布限制，请降低 DPI。')
  }

  canvas.width = width
  canvas.height = height
  const task = page.render({ canvas, viewport, background: 'white' })
  const cancel = () => task.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await task.promise
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', cancel)
    page.cleanup()
  }
}

export async function renderPdfImage(
  document: PDFDocumentProxy,
  pageNumber: number,
  options: PdfImageOptions,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  const page = await document.getPage(pageNumber)
  const canvas = window.document.createElement('canvas')
  try {
    await renderPdfCanvas(page, canvas, dpiToScale(options.dpi), signal)
    const mime = imageMimeTypes[options.format]
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, options.quality),
    )
    signal.throwIfAborted()
    if (!blob) throw new Error('图片编码失败，请尝试降低 DPI。')
    if (blob.type !== mime)
      throw new Error(`当前浏览器不支持导出 ${options.format}，请选择其他格式。`)
    return blob
  } finally {
    releaseCanvas(canvas)
  }
}

let previewQueue: Promise<void> = Promise.resolve()

export function renderPdfImagePreview(
  document: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  maxWidth: number,
  maxHeight: number,
  signal: AbortSignal,
) {
  const render = previewQueue.then(async () => {
    signal.throwIfAborted()
    const page = await document.getPage(pageNumber)
    const { width, height } = page.getViewport({ scale: 1 })
    await renderPdfCanvas(page, canvas, Math.min(maxWidth / width, maxHeight / height), signal)
  })
  previewQueue = render.catch(() => {})
  return render
}

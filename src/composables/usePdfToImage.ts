import { onBeforeUnmount, ref, shallowRef } from 'vue'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import {
  archiveEntryName,
  archiveFilename,
  imageFilename,
  type ImageSize,
  type PdfImageOptions,
} from '@/lib/pdf/image'
import { renderPdfImage } from '@/lib/pdf/imageRender'
import { loadPdfPreview } from '@/lib/pdf/preview'
import { StoreZip } from '@/lib/pdf/zip'

interface PdfImagePage extends ImageSize {
  number: number
}

interface PdfImageDocument {
  proxy: PDFDocumentProxy
  pages: PdfImagePage[]
}

export function usePdfToImage() {
  const file = shallowRef<File>()
  const pdf = shallowRef<PdfImageDocument>()
  const loading = ref(false)
  const error = ref('')
  const notice = ref('')
  const progress = ref<{ page: number; done: number; total: number; cancelling: boolean }>()
  const downloads = new Map<string, ReturnType<typeof setTimeout>>()
  let loadingTask: PDFDocumentLoadingTask | undefined
  let loadVersion = 0
  let exporting: AbortController | undefined

  function releaseTask() {
    const task = loadingTask
    loadingTask = undefined
    if (task) void task.destroy().catch(() => {})
  }

  function releaseDownload(url: string) {
    clearTimeout(downloads.get(url))
    URL.revokeObjectURL(url)
    downloads.delete(url)
  }

  function clear() {
    loadVersion++
    exporting?.abort()
    exporting = undefined
    progress.value = undefined
    file.value = undefined
    pdf.value = undefined
    error.value = ''
    notice.value = ''
    loading.value = false
    releaseTask()
    for (const url of downloads.keys()) releaseDownload(url)
  }

  async function load(next: File) {
    clear()
    const version = loadVersion
    file.value = next
    loading.value = true
    try {
      const header = await next.slice(0, 1024).arrayBuffer()
      if (version !== loadVersion) return
      if (!new TextDecoder().decode(header).includes('%PDF-')) {
        error.value =
          /\.pdf$/i.test(next.name) || next.type === 'application/pdf'
            ? '无法识别 PDF 内容，文件可能已损坏。'
            : '请选择有效的 PDF 文件。'
        return
      }

      const bytes = new Uint8Array(await next.arrayBuffer())
      if (version !== loadVersion) return
      loadingTask = loadPdfPreview(bytes)
      const proxy = await loadingTask.promise
      if (version !== loadVersion) return
      const permissions = await proxy.getPermissions()
      if (version !== loadVersion) return
      if (permissions !== null) {
        error.value = '不支持加密 PDF，请先解除加密后再试。'
        return
      }

      const pages: PdfImagePage[] = []
      for (let number = 1; number <= proxy.numPages; number++) {
        const page = await proxy.getPage(number)
        if (version !== loadVersion) return
        const { width, height } = page.getViewport({ scale: 1 })
        pages.push({ number, width, height })
      }
      if (!pages.length) throw new Error('Empty PDF')
      pdf.value = { proxy, pages }
    } catch (cause) {
      if (version !== loadVersion) return
      error.value =
        cause instanceof Error && cause.name === 'PasswordException'
          ? '不支持加密 PDF，请先解除加密后再试。'
          : '无法读取 PDF，文件可能已损坏或格式不受支持。'
    } finally {
      if (version === loadVersion) {
        loading.value = false
        if (!pdf.value) {
          file.value = undefined
          releaseTask()
        }
      }
    }
  }

  function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    downloads.set(
      url,
      setTimeout(() => releaseDownload(url), 1000),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
    }
  }

  async function exportPages(pages: number[], options: PdfImageOptions) {
    if (!file.value || !pdf.value || exporting || !pages.length) return
    const filename = file.value.name
    const { proxy } = pdf.value
    const controller = new AbortController()
    const { signal } = controller
    exporting = controller
    error.value = ''
    notice.value = ''
    const zip = pages.length > 1 ? new StoreZip() : undefined
    let done = 0
    let current = 0

    try {
      for (const page of pages) {
        current = page
        progress.value = { page, done, total: pages.length, cancelling: false }
        const image = await renderPdfImage(proxy, page, options, signal)
        if (zip) await zip.add(archiveEntryName(page, options.format), image, signal)
        signal.throwIfAborted()
        done++
        if (!zip) download(image, imageFilename(filename, page, options))
      }
      if (zip) download(zip.finish(), archiveFilename(filename, options.dpi))
    } catch (cause) {
      if (exporting !== controller) return
      if (signal.aborted) {
        notice.value = '已取消导出。'
      } else {
        const detail = cause instanceof Error ? cause.message : ''
        error.value = `第 ${current} 页导出失败。${detail || '请尝试降低 DPI 或重新选择文件。'}`
      }
    } finally {
      if (exporting === controller) {
        exporting = undefined
        progress.value = undefined
      }
    }
  }

  function cancelExport() {
    if (progress.value) progress.value.cancelling = true
    exporting?.abort()
  }

  onBeforeUnmount(clear)

  return { file, pdf, loading, error, notice, progress, load, clear, exportPages, cancelExport }
}

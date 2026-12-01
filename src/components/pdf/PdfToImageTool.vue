<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Download, FileText, Info, LoaderCircle, Upload } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { usePdfToImage } from '@/composables/usePdfToImage'
import {
  canRenderImage,
  DEFAULT_DPI,
  IMAGE_FORMATS,
  outputSize,
  parseDpi,
  sizeLabel,
} from '@/lib/pdf/image'
import PdfImageCanvas from './PdfImageCanvas.vue'
import PdfImagePageCard from './PdfImagePageCard.vue'
import PdfImageSettings from './PdfImageSettings.vue'

const { file, pdf, loading, error, notice, progress, load, clear, exportPages, cancelExport } =
  usePdfToImage()
const input = ref<HTMLInputElement>()
const dragging = ref(false)
const selected = ref(new Set<number>())
const dpi = ref<string | number>(DEFAULT_DPI)
const format = ref<string>('PNG')
const quality = ref([92])
const previewPage = ref<number>()
const previewTrigger = shallowRef<HTMLElement>()

const validDpi = computed(() => parseDpi(dpi.value))
const pageCards = computed(() =>
  (pdf.value?.pages ?? []).map((page) => {
    const size = validDpi.value === null ? null : outputSize(page, validDpi.value)
    return {
      number: page.number,
      size,
      dimensions: size ? sizeLabel(size) : '—',
      downloadable: size !== null && canRenderImage(size),
    }
  }),
)
const selectedPages = computed(() =>
  pageCards.value.filter((page) => selected.value.has(page.number)),
)
const canExport = computed(
  () => selectedPages.value.length > 0 && selectedPages.value.every((page) => page.downloadable),
)
const oversized = computed(
  () => validDpi.value !== null && selectedPages.value.some((page) => !page.downloadable),
)
const highResolution = computed(
  () =>
    validDpi.value !== null &&
    (validDpi.value > 300 ||
      pageCards.value.some(({ size }) => size && size.width * size.height >= 16_000_000)),
)
const previewCard = computed(() =>
  previewPage.value === undefined ? undefined : pageCards.value[previewPage.value - 1],
)
const firstPageSize = computed(() => pageCards.value[0]?.dimensions ?? '—')
const fileSize = computed(() => {
  const bytes = file.value?.size ?? 0
  return bytes >= 1024 ** 2
    ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`
})

watch(pdf, (value) => {
  selected.value = new Set(value?.pages.map((page) => page.number))
  previewPage.value = undefined
})

function chooseFile(event: Event) {
  const element = event.target as HTMLInputElement
  const next = element.files?.[0]
  element.value = ''
  if (next) void load(next)
}

function dropFile(event: DragEvent) {
  dragging.value = false
  const next = event.dataTransfer?.files[0]
  if (next) void load(next)
}

function leaveDropzone(event: DragEvent) {
  if (
    event.currentTarget instanceof HTMLElement &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  )
    return
  dragging.value = false
}

function selectPages(mode: 'all' | 'invert' | 'first') {
  if (mode === 'first') {
    selected.value = new Set([1])
    return
  }
  selected.value = new Set(
    pageCards.value
      .filter((page) => mode === 'all' || !selected.value.has(page.number))
      .map((page) => page.number),
  )
}

function setSelected(page: number, value: boolean) {
  if (value) selected.value.add(page)
  else selected.value.delete(page)
}

function showPreview(page: number, event: MouseEvent) {
  previewTrigger.value =
    event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
  previewPage.value = page
}

function exportImages(page?: number) {
  const imageFormat = IMAGE_FORMATS.find((option) => option === format.value)
  if (validDpi.value === null || !imageFormat) return
  const pages = page === undefined ? selectedPages.value : [pageCards.value[page - 1]]
  if (!pages.every((item) => item?.downloadable)) return
  void exportPages(
    pages.flatMap((item) => (item ? [item.number] : [])),
    {
      dpi: validDpi.value,
      format: imageFormat,
      quality: (quality.value[0] ?? 92) / 100,
    },
  )
}
</script>

<template>
  <div class="space-y-5">
    <input
      ref="input"
      type="file"
      accept=".pdf,application/pdf"
      class="hidden"
      aria-label="选择 PDF 文件"
      @change="chooseFile"
    />
    <section
      aria-label="PDF 文件"
      @dragover.prevent="dragging = true"
      @dragleave="leaveDropzone"
      @drop.prevent="dropFile"
    >
      <div
        v-if="file"
        class="flex flex-wrap items-center gap-4 rounded-panel border p-4 sm:p-5"
        :class="dragging ? 'border-ink bg-control' : 'border-line bg-raised'"
      >
        <div
          class="grid size-11 shrink-0 place-items-center rounded-control border border-line bg-control text-ink"
        >
          <LoaderCircle v-if="loading" class="size-5 animate-spin" aria-hidden="true" />
          <FileText v-else class="size-5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1 basis-40">
          <h2 class="truncate text-sm font-semibold text-ink" :title="file.name">
            {{ file.name }}
          </h2>
          <p v-if="loading" class="mt-1 text-sm text-ink-muted" role="status">正在读取 PDF…</p>
          <ul
            v-else-if="pdf"
            class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums"
          >
            <li>{{ pdf.pages.length }} 页</li>
            <li>{{ fileSize }}</li>
            <li>首页输出：{{ firstPageSize }}</li>
          </ul>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" @click="input?.click()">
            <Upload class="size-4" aria-hidden="true" />
            更换 PDF
          </Button>
          <Button variant="ghost" size="sm" @click="clear">清空</Button>
        </div>
      </div>
      <Button
        v-else
        variant="ghost"
        class="w-full flex-col gap-3 rounded-panel border-2! border-dashed! px-6 py-10 sm:py-14"
        :class="dragging ? 'border-ink bg-control' : 'border-line bg-raised'"
        @click="input?.click()"
      >
        <span class="grid size-12 place-items-center rounded-control border border-line bg-control">
          <Upload class="size-5" aria-hidden="true" />
        </span>
        <span class="space-y-1">
          <span class="block text-base font-semibold">点击选择或拖入 PDF</span>
          <span class="block text-sm font-normal text-ink-muted">一次处理一份 PDF 文件</span>
        </span>
      </Button>
    </section>

    <Alert v-if="error && !pdf" variant="danger">
      <AlertDescription>{{ error }}</AlertDescription>
    </Alert>

    <div v-if="pdf" class="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <PdfImageSettings
        v-model:dpi="dpi"
        v-model:format="format"
        v-model:quality="quality"
        :disabled="!!progress"
        class="lg:sticky lg:top-20"
      >
        <Alert v-if="oversized || highResolution" variant="neutral">
          <template #icon><Info class="size-4" /></template>
          <AlertDescription v-if="oversized"
            >部分选中页面超出画布容量。请降低 DPI 或缩小选页范围后导出。</AlertDescription
          >
          <AlertDescription v-else
            >高分辨率会增加内存占用和导出时间，建议分批导出。</AlertDescription
          >
        </Alert>
        <div v-if="progress" class="space-y-2.5">
          <div class="flex flex-wrap justify-between gap-2 text-sm text-ink-muted" role="status">
            <span>{{ progress.cancelling ? '正在取消…' : `正在处理第 ${progress.page} 页` }}</span>
            <span class="tabular-nums">{{ progress.done }} / {{ progress.total }}</span>
          </div>
          <Progress
            :model-value="progress.done"
            :max="progress.total"
            aria-label="图片导出进度"
            tone="accent"
          />
          <Button
            variant="secondary"
            class="w-full"
            :disabled="progress.cancelling"
            @click="cancelExport"
          >
            取消导出
          </Button>
        </div>
        <Button v-else class="w-full" :disabled="!canExport" @click="exportImages()">
          <Download class="size-4" aria-hidden="true" />
          导出所选页面{{ selected.size > 1 ? '（ZIP）' : '' }}
        </Button>
        <Alert v-if="error" variant="danger">
          <AlertDescription>{{ error }}</AlertDescription>
        </Alert>
        <p v-if="notice" class="text-sm text-ink-muted" role="status">{{ notice }}</p>
      </PdfImageSettings>

      <section aria-labelledby="pdf-image-pages" class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div class="flex items-center gap-2">
            <h2 id="pdf-image-pages" class="text-sm font-semibold text-ink">页面</h2>
            <Badge variant="outline">已选 {{ selected.size }} / {{ pdf.pages.length }} 页</Badge>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="sm" :disabled="!!progress" @click="selectPages('all')"
              >全选</Button
            >
            <Button
              variant="secondary"
              size="sm"
              :disabled="!!progress"
              @click="selectPages('invert')"
              >反选</Button
            >
            <Button
              variant="secondary"
              size="sm"
              :disabled="!!progress"
              @click="selectPages('first')"
              >仅选首页</Button
            >
          </div>
        </div>
        <ul class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
          <PdfImagePageCard
            v-for="page in pageCards"
            :key="page.number"
            :document="pdf.proxy"
            :page="page.number"
            :dimensions="page.dimensions"
            :model-value="selected.has(page.number)"
            :exporting="!!progress"
            :downloadable="page.downloadable"
            @update:model-value="setSelected(page.number, $event)"
            @preview="showPreview(page.number, $event)"
            @download="exportImages(page.number)"
          />
        </ul>
      </section>

      <Dialog :open="!!previewCard" @update:open="!$event && (previewPage = undefined)">
        <DialogContent
          class="max-h-[calc(100dvh-2rem)] w-[min(56rem,calc(100vw-2rem))] overflow-auto"
          :final-focus="() => previewTrigger ?? null"
        >
          <template v-if="previewCard">
            <DialogTitle class="pr-8">第 {{ previewCard.number }} 页</DialogTitle>
            <DialogDescription class="text-sm text-ink-muted"
              >预计输出：{{ previewCard.dimensions }}</DialogDescription
            >
            <PdfImageCanvas
              :document="pdf.proxy"
              :page="previewCard.number"
              :max-width="1200"
              :max-height="1400"
              class="mt-4 h-[66dvh] rounded-control bg-control"
            />
          </template>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</template>

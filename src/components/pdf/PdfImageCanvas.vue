<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { LoaderCircle } from 'lucide-vue-next'
import { releaseCanvas, renderPdfImagePreview } from '@/lib/pdf/imageRender'

const props = defineProps<{
  document: PDFDocumentProxy
  page: number
  maxWidth: number
  maxHeight: number
  lazy?: boolean
}>()

const container = ref<HTMLSpanElement>()
const canvas = ref<HTMLCanvasElement>()
const visible = ref(false)
const state = ref<'loading' | 'ready' | 'error'>('loading')
let observer: IntersectionObserver | undefined

watch(
  [canvas, visible, () => props.document, () => props.page] as const,
  ([target, active, document, page], _, onCleanup) => {
    state.value = 'loading'
    if (!target || !active) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => {
      controller.abort()
      releaseCanvas(target)
    })

    void renderPdfImagePreview(document, page, target, props.maxWidth, props.maxHeight, signal)
      .then(() => {
        if (!signal.aborted) state.value = 'ready'
      })
      .catch(() => {
        if (!signal.aborted) {
          releaseCanvas(target)
          state.value = 'error'
        }
      })
  },
  { flush: 'post' },
)

onMounted(() => {
  if (!props.lazy || typeof IntersectionObserver !== 'function' || !container.value) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        visible.value = true
        observer?.disconnect()
      }
    },
    { rootMargin: '160px' },
  )
  observer.observe(container.value)
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <span
    ref="container"
    class="relative grid min-h-0 w-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden"
  >
    <LoaderCircle
      v-if="visible && state === 'loading'"
      class="absolute size-5 animate-spin text-ink-muted"
      role="img"
      aria-label="正在加载预览"
    />
    <span v-if="state === 'error'" class="absolute text-sm text-ink-muted">无法预览此页</span>
    <canvas
      v-show="state === 'ready'"
      ref="canvas"
      class="max-h-full max-w-full object-contain"
      width="0"
      height="0"
      role="img"
      :aria-label="`第 ${page} 页预览`"
    />
  </span>
</template>

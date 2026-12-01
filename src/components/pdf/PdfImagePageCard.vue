<script setup lang="ts">
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Download, Maximize2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import PdfImageCanvas from './PdfImageCanvas.vue'

defineProps<{
  document: PDFDocumentProxy
  page: number
  dimensions: string
  exporting: boolean
  downloadable: boolean
}>()
const selected = defineModel<boolean>({ required: true })
const emit = defineEmits<{ preview: [event: MouseEvent]; download: [] }>()
</script>

<template>
  <li class="min-w-0 rounded-panel border border-line bg-raised p-2.5">
    <div class="relative">
      <Button
        variant="ghost"
        class="group relative w-full p-0!"
        :aria-label="`放大预览第 ${page} 页`"
        aria-haspopup="dialog"
        @click="emit('preview', $event)"
      >
        <PdfImageCanvas
          :document="document"
          :page="page"
          :max-width="260"
          :max-height="320"
          lazy
          class="h-36 rounded-control bg-control sm:h-44"
        />
        <span
          class="absolute end-1.5 bottom-1.5 grid size-7 place-items-center rounded-control border border-line bg-raised text-ink-muted group-hover:text-ink"
        >
          <Maximize2 class="size-3.5" />
        </span>
      </Button>
    </div>
    <div class="mt-2 flex items-center justify-between gap-1">
      <div class="flex min-w-0 items-center gap-2">
        <Checkbox
          :id="`pdf-image-page-${page}`"
          :model-value="selected"
          :disabled="exporting"
          @update:model-value="selected = $event === true"
        />
        <div class="min-w-0 leading-tight">
          <Label :for="`pdf-image-page-${page}`" class="cursor-pointer text-ink"
            >第 {{ page }} 页</Label
          >
          <div class="text-xs break-words text-ink-muted tabular-nums">{{ dimensions }}</div>
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        class="w-8 shrink-0 px-0"
        :disabled="!downloadable || exporting"
        :aria-label="`下载第 ${page} 页`"
        @click="emit('download')"
      >
        <Download class="size-4" />
      </Button>
    </div>
  </li>
</template>

<script setup lang="ts">
import { ImageDown, Info, ShieldCheck } from 'lucide-vue-next'
import PdfToImageTool from '@/components/pdf/PdfToImageTool.vue'
import ToolPageHeader from '@/components/ToolPageHeader.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
</script>

<template>
  <div class="space-y-5 pb-10">
    <ToolPageHeader
      title="PDF 转图片"
      description="从 PDF 中选取页面，导出为 PNG、JPEG 或 WebP。"
      :icon="ImageDown"
    >
      <template #badges>
        <Badge variant="outline">
          <ShieldCheck class="size-3.5 text-accent" aria-hidden="true" />
          本地离线处理
        </Badge>
      </template>
      <template #actions>
        <Tooltip>
          <TooltipTrigger as-child>
            <Button variant="secondary" size="sm">
              <Info class="size-4" aria-hidden="true" />
              DPI 说明
            </Button>
          </TooltipTrigger>
          <TooltipContent
            class="max-w-80 flex-col items-start gap-1.5 py-2 text-xs leading-5 font-normal"
          >
            <p>DPI 决定输出像素尺寸。PDF 每英寸有 72 个标准点，因此按 DPI ÷ 72 缩放。</p>
            <p>150 DPI 适合日常使用，300 DPI 适合打印。文件仅在浏览器中处理，不会上传。</p>
          </TooltipContent>
        </Tooltip>
      </template>
    </ToolPageHeader>
    <PdfToImageTool />
  </div>
</template>

<script setup lang="ts">
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Slider } from '@/components/ui/slider'
import { IMAGE_FORMATS, MAX_DPI, MIN_DPI, parseDpi } from '@/lib/pdf/image'

defineProps<{ disabled: boolean }>()
const dpi = defineModel<string | number>('dpi', { required: true })
const format = defineModel<string>('format', { required: true })
const quality = defineModel<number[]>('quality', { required: true })

const presets = [
  { value: 72, label: '屏幕预览' },
  { value: 150, label: '默认推荐' },
  { value: 200, label: '清晰' },
  { value: 300, label: '高清打印' },
]
</script>

<template>
  <Card>
    <CardHeader>
      <template #title>输出设置</template>
    </CardHeader>
    <CardContent class="space-y-5">
      <div class="space-y-2.5">
        <Label for="pdf-image-dpi">分辨率 (DPI)</Label>
        <div class="grid grid-cols-4 gap-1.5">
          <Button
            v-for="preset in presets"
            :key="preset.value"
            size="sm"
            :variant="parseDpi(dpi) === preset.value ? 'primary' : 'secondary'"
            :aria-pressed="parseDpi(dpi) === preset.value"
            :aria-label="`${preset.value} DPI，${preset.label}`"
            :title="preset.label"
            :disabled="disabled"
            class="px-1"
            @click="dpi = preset.value"
          >
            {{ preset.value }}
          </Button>
        </div>
        <Input
          id="pdf-image-dpi"
          v-model="dpi"
          type="number"
          inputmode="numeric"
          :min="MIN_DPI"
          :max="MAX_DPI"
          :step="1"
          :disabled="disabled"
          :invalid="parseDpi(dpi) === null"
          :aria-describedby="parseDpi(dpi) === null ? 'pdf-dpi-error' : undefined"
        />
        <p v-if="parseDpi(dpi) === null" id="pdf-dpi-error" class="text-xs text-danger">
          请输入 {{ MIN_DPI }} 至 {{ MAX_DPI }} 之间的整数 DPI。
        </p>
      </div>

      <div class="space-y-2.5">
        <span id="pdf-image-format" class="text-[13px] font-medium text-ink-muted">图片格式</span>
        <RadioGroup
          v-model="format"
          orientation="horizontal"
          aria-labelledby="pdf-image-format"
          :disabled="disabled"
          class="flex flex-wrap gap-x-3 gap-y-2"
        >
          <div v-for="option in IMAGE_FORMATS" :key="option" class="flex items-center gap-1.5">
            <RadioGroupItem :id="`pdf-image-format-${option}`" :value="option" />
            <Label :for="`pdf-image-format-${option}`" class="cursor-pointer text-ink">{{
              option
            }}</Label>
          </div>
        </RadioGroup>
      </div>

      <div v-if="format !== 'PNG'" class="space-y-2">
        <div class="flex justify-between gap-2 text-[13px] font-medium text-ink-muted">
          <span id="pdf-image-quality">图片质量</span>
          <span class="tabular-nums">{{ quality[0] }}%</span>
        </div>
        <Slider
          v-model="quality"
          :min="1"
          :max="100"
          :disabled="disabled"
          aria-labelledby="pdf-image-quality"
        />
      </div>
      <slot />
    </CardContent>
  </Card>
</template>

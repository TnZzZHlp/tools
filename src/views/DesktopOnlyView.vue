<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ArrowLeft, Check, ClipboardCopy, Monitor, Smartphone } from 'lucide-vue-next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { findToolByPath } from '@/lib/tools'

const route = useRoute()

const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const targetPath = computed(() => {
  const raw = route.query.from
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) {
    return value
  }
  return '/tools/exam-paper'
})

const toolName = computed(() => {
  const purePath = targetPath.value.split('?')[0]?.split('#')[0] ?? targetPath.value
  return findToolByPath(purePath)?.name ?? '当前工具'
})

const shareUrl = computed(() => {
  if (typeof window === 'undefined') return targetPath.value
  return `${window.location.origin}${targetPath.value}`
})

onMounted(() => {
  document.title = `请使用电脑打开 · ${toolName.value} · Tools`
})

onBeforeUnmount(() => clearTimeout(copyTimer))

async function copyShareUrl() {
  try {
    await navigator.clipboard?.writeText(shareUrl.value)
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1800)
  } catch {
    // Ignore clipboard rejection in restricted mobile webviews.
  }
}
</script>

<template>
  <main
    class="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-surface px-4 py-10 text-ink"
  >
    <section
      class="w-full max-w-md space-y-5 rounded-panel-lg border border-line bg-raised p-6 text-center shadow-popup sm:p-7"
    >
      <div class="flex flex-col items-center gap-3">
        <div class="relative flex size-16 items-center justify-center rounded-panel border border-line bg-surface text-ink">
          <Monitor class="size-8 text-accent" aria-hidden="true" />
          <span
            class="absolute -right-1.5 -bottom-1.5 flex size-7 items-center justify-center rounded-full border border-line bg-raised text-ink-muted"
            aria-hidden="true"
          >
            <Smartphone class="size-3.5" />
          </span>
        </div>

        <Badge variant="outline" class="px-2.5 py-0.5 text-[12px]">仅支持电脑端访问</Badge>

        <div class="space-y-1.5">
          <h1 class="text-[19px] font-semibold tracking-tight text-ink">
            请使用电脑浏览器打开
          </h1>
          <p class="text-[13px] leading-6 text-ink-muted">
            「<strong class="font-medium text-ink">{{ toolName }}</strong>」包含多栏编辑与实时排版工作区，为保证录入体验与导出效果，暂不支持在手机端打开。
          </p>
        </div>
      </div>

      <div class="space-y-2 rounded-control border border-line bg-surface p-3 text-left">
        <p class="text-[11px] font-medium text-ink-muted">电脑端访问链接</p>
        <p class="break-all font-mono text-[12px] leading-5 text-ink select-all">
          {{ shareUrl }}
        </p>
      </div>

      <div class="flex flex-col gap-2.5">
        <Button
          type="button"
          variant="primary"
          size="md"
          class="w-full justify-center"
          @click="copyShareUrl"
        >
          <Check v-if="copied" class="size-4" />
          <ClipboardCopy v-else class="size-4" />
          {{ copied ? '已复制链接，去电脑粘贴打开' : '复制链接发送到电脑' }}
        </Button>

        <RouterLink
          to="/"
          class="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-control border border-line bg-surface px-4 text-[13px] font-medium text-ink transition-colors hover:bg-control"
        >
          <ArrowLeft class="size-4" />
          返回工具集首页
        </RouterLink>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Compass, Home } from 'lucide-vue-next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const route = useRoute()
const router = useRouter()

const requestedPath = computed(() => route.fullPath || '/')

onMounted(() => {
  document.title = '404 · 页面不存在 · Tools'
})

function handleGoBack() {
  if (typeof window !== 'undefined' && window.history.length > 1) {
    router.back()
    return
  }
  void router.push('/')
}
</script>

<template>
  <section class="flex flex-1 flex-col items-center justify-center py-12 text-center">
    <div
      class="w-full max-w-md space-y-5 rounded-panel-lg border border-line bg-raised p-7 shadow-popup sm:p-8"
    >
      <div class="flex flex-col items-center gap-3">
        <div
          class="flex size-14 items-center justify-center rounded-panel border border-line bg-surface text-ink"
        >
          <Compass class="size-7 text-accent" aria-hidden="true" />
        </div>

        <Badge variant="outline" class="px-2.5 py-0.5 font-mono text-[12px] tabular-nums">
          404 NOT FOUND
        </Badge>

        <p class="font-condensed text-[56px] leading-none font-bold tracking-tight text-ink">404</p>

        <div class="space-y-1.5">
          <h1 class="text-[19px] font-semibold tracking-tight text-ink">页面不存在</h1>
          <p class="text-[13px] leading-6 text-ink-muted">
            您访问的地址可能已下线、移除或输入有误，请检查链接或返回工具集首页。
          </p>
        </div>
      </div>

      <div class="rounded-control border border-line bg-surface px-3 py-2 text-left">
        <p class="text-[11px] font-medium text-ink-muted">请求路径</p>
        <p class="mt-0.5 break-all font-mono text-[12px] text-ink">
          {{ requestedPath }}
        </p>
      </div>

      <div class="flex flex-col gap-2.5 sm:flex-row">
        <Button
          type="button"
          variant="secondary"
          size="md"
          class="w-full justify-center sm:flex-1"
          @click="handleGoBack"
        >
          <ArrowLeft class="size-4" />
          返回上一页
        </Button>

        <RouterLink
          to="/"
          class="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-control bg-ink px-4 text-[13px] font-medium text-surface transition-opacity hover:opacity-90 sm:flex-1"
        >
          <Home class="size-4" />
          返回首页
        </RouterLink>
      </div>
    </div>
  </section>
</template>

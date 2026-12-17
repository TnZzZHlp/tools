<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ClipboardPaste, Eraser, FolderPlus, Layers, Sparkles } from 'lucide-vue-next'

import ExamRichEditor from './ExamRichEditor.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useExamPaperContext } from '@/composables/useExamPaperEditor'
import { parseExamQuestions } from '@/lib/exam-paper/parser'
import { formatScore, toChineseNumeral } from '@/lib/exam-paper/render'
import { hasRichContent, richTextToPlainText } from '@/lib/exam-paper/richText'
import { createSection, type SectionItem } from '@/lib/exam-paper/types'

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  appended: [payload: { questionCount: number; sectionCount: number; targetLabel: string }]
}>()

const editor = useExamPaperContext()

const PARSED_SECTIONS_TARGET = '__parsed_sections__'
const NEW_SECTION_TARGET = '__new_section__'

const rawInput = ref('')
const targetMode = ref<string>(NEW_SECTION_TARGET)
const userPickedTarget = ref(false)
const pasteEditorRef = ref<{ focus: () => void } | null>(null)

const parsed = computed(() => parseExamQuestions(rawInput.value))

const sectionTargets = computed(() =>
  editor.doc.value.sections.map((section, idx) => ({
    id: section.id,
    label: `${toChineseNumeral(idx + 1)}、${section.title.trim() || '未命名大题'}`,
  })),
)

function defaultTargetForCurrentState(): string {
  const activeId = editor.activeSection.value?.id
  if (activeId && editor.doc.value.sections.some((sec) => sec.id === activeId)) {
    return activeId
  }
  const firstId = editor.doc.value.sections[0]?.id
  return firstId ?? NEW_SECTION_TARGET
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  userPickedTarget.value = false
  targetMode.value = defaultTargetForCurrentState()
  await nextTick()
  pasteEditorRef.value?.focus()
})

watch(
  () => ({
    hasExplicitSections: parsed.value.hasExplicitSections,
    sectionCount: parsed.value.sections.length,
  }),
  ({ hasExplicitSections, sectionCount }) => {
    if (userPickedTarget.value) return
    if (hasExplicitSections && sectionCount > 1) {
      targetMode.value = PARSED_SECTIONS_TARGET
    } else if (targetMode.value === PARSED_SECTIONS_TARGET && !hasExplicitSections) {
      targetMode.value = defaultTargetForCurrentState()
    }
  },
)

function handleTargetChange(val: unknown) {
  if (typeof val !== 'string') return
  userPickedTarget.value = true
  targetMode.value = val
}

function itemTypeLabel(item: SectionItem): string {
  if (item.kind === 'group') return `材料题 · ${item.questions.length}题`
  if (item.kind === 'compound') return `多问大题 · ${item.subQuestions.length}问`
  if (item.options.length > 0) return `选择题 · ${item.options.length}选项`
  return '普通题'
}

function itemSummaryText(item: SectionItem): string {
  if (item.kind === 'group') {
    const plain = richTextToPlainText(item.passage).trim().replace(/\s+/g, ' ')
    return plain || (hasRichContent(item.passage) ? '[图文/表格材料]' : '材料题')
  }
  const plain = richTextToPlainText(item.stem).trim().replace(/\s+/g, ' ')
  return plain || (hasRichContent(item.stem) ? '[图文/表格题目]' : '空题干')
}

function itemHasAnswer(item: SectionItem): boolean {
  if (item.kind === 'standard') return hasRichContent(item.answer)
  if (item.kind === 'compound') return item.subQuestions.some((sub) => hasRichContent(sub.answer))
  return item.questions.some((child) => hasRichContent(child.answer))
}

function itemHasAnalysis(item: SectionItem): boolean {
  if (item.kind === 'standard') {
    return hasRichContent(item.analysis) || item.steps.some((s) => hasRichContent(s))
  }
  if (item.kind === 'compound') {
    return item.subQuestions.some(
      (sub) => hasRichContent(sub.analysis) || sub.steps.some((s) => hasRichContent(s)),
    )
  }
  return item.questions.some(
    (child) => hasRichContent(child.analysis) || child.steps.some((s) => hasRichContent(s)),
  )
}

const hasAnyParsedAnswer = computed(() => parsed.value.items.some(itemHasAnswer))
const hasAnyParsedAnalysis = computed(() => parsed.value.items.some(itemHasAnalysis))

function confirmAppend() {
  const result = parsed.value
  if (result.items.length === 0) return

  if (targetMode.value === PARSED_SECTIONS_TARGET && result.hasExplicitSections) {
    editor.applyImport(
      {
        title: editor.doc.value.title,
        sections: result.sections,
      },
      'append',
    )
    emit('appended', {
      questionCount: result.questionCount,
      sectionCount: result.sections.length,
      targetLabel: '试卷末尾',
    })
  } else if (
    targetMode.value === NEW_SECTION_TARGET ||
    !editor.doc.value.sections.some((sec) => sec.id === targetMode.value)
  ) {
    const firstSec = result.sections[0]
    const createdSection = createSection({
      title: result.hasExplicitSections && firstSec?.title ? firstSec.title : '新增试题',
      scoreMode: firstSec?.scoreMode ?? 'none',
      scorePerQuestion: firstSec?.scorePerQuestion,
      items: result.items,
    })
    editor.applyImport(
      {
        title: editor.doc.value.title,
        sections: [createdSection],
      },
      'append',
    )
    emit('appended', {
      questionCount: result.questionCount,
      sectionCount: 1,
      targetLabel: createdSection.title,
    })
  } else {
    const targetSec = sectionTargets.value.find((sec) => sec.id === targetMode.value)
    const count = editor.appendItemsToSection(targetMode.value, result.items)
    emit('appended', {
      questionCount: count,
      sectionCount: 0,
      targetLabel: targetSec?.label ?? '当前大题',
    })
  }

  rawInput.value = ''
  open.value = false
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[88dvh] w-[min(44rem,calc(100vw-2rem))] flex-col gap-4">
      <div class="space-y-1 pr-6">
        <DialogTitle class="flex items-center gap-2">
          <ClipboardPaste class="size-4.5 text-accent" />
          <span>粘贴识别并追加题目</span>
        </DialogTitle>
        <DialogDescription>
          粘贴 1 道或多道题目（支持从 Word、WPS、题库网页直接复制），系统会自动拆分为题干、选项、小问及答案解析，并保留波浪线、着重号、上下标、图片和表格。
        </DialogDescription>
      </div>

      <!-- Rich Paste Input -->
      <div class="flex min-h-0 flex-1 flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[12px] text-ink-muted">
            直接粘贴单个题目（可不带题号）或多个题目（带 1./2. 题号或空行分隔）
          </span>
          <Button
            v-if="hasRichContent(rawInput)"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-7 px-2 text-[12px] text-ink-muted"
            @click="rawInput = ''"
          >
            <Eraser class="size-3.5" />
            清空
          </Button>
        </div>

        <div class="min-h-44 flex-1 overflow-y-auto">
          <ExamRichEditor
            ref="pasteEditorRef"
            v-model="rawInput"
            :show-toolbar="false"
            min-height-class="min-h-44"
            placeholder="在此粘贴 1 道或多道题目…&#10;例如：&#10;1. 下列关于细胞呼吸的说法正确的是（ ）&#10;A. 只在线粒体中进行   B. 产生大量 ATP&#10;C. 不释放热量         D. 不消耗氧气&#10;答案：B"
          />
        </div>
      </div>

      <!-- Recognition Preview -->
      <div
        v-if="parsed.items.length > 0"
        class="flex shrink-0 flex-col gap-2 rounded-control border border-line bg-surface p-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span class="flex items-center gap-1.5 font-medium text-ink">
            <Sparkles class="size-4 text-accent" />
            已识别 {{ parsed.questionCount }} 道题
            <span v-if="parsed.hasExplicitSections" class="text-ink-muted">
              （{{ parsed.sections.length }} 个大题）
            </span>
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge v-if="hasAnyParsedAnswer" variant="accent" class="text-[11px]">含答案</Badge>
            <Badge v-if="hasAnyParsedAnalysis" variant="accent-alt" class="text-[11px]">含解析</Badge>
          </div>
        </div>

        <ul class="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[12px]">
          <li
            v-for="(item, idx) in parsed.items"
            :key="item.id"
            class="flex items-center gap-2 rounded-[8px] border border-line bg-raised px-2.5 py-1.5"
          >
            <span
              class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] bg-surface px-1 font-mono text-[11px] text-ink tabular-nums"
            >
              {{ idx + 1 }}
            </span>
            <Badge variant="outline" class="shrink-0 gap-1 text-[11px]">
              <FolderPlus v-if="item.kind === 'group'" class="size-3 text-accent-alt" />
              <Layers v-else-if="item.kind === 'compound'" class="size-3 text-ink-muted" />
              {{ itemTypeLabel(item) }}
            </Badge>
            <span class="min-w-0 flex-1 truncate text-ink">
              {{ itemSummaryText(item) }}
            </span>
            <span
              v-if="item.kind !== 'group' && typeof item.score === 'number'"
              class="shrink-0 font-mono text-[11px] text-ink-muted tabular-nums"
            >
              {{ formatScore(item.score) }}分
            </span>
            <span v-if="itemHasAnswer(item)" class="shrink-0 text-[11px] text-accent">答</span>
            <span v-if="itemHasAnalysis(item)" class="shrink-0 text-[11px] text-accent-alt">解</span>
          </li>
        </ul>
      </div>

      <!-- Destination & Confirm Footer -->
      <div class="flex shrink-0 flex-wrap items-center justify-between gap-2.5 pt-1">
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <span class="shrink-0 text-[12px] text-ink-muted">追加位置</span>
          <Select :model-value="targetMode" @update:model-value="handleTargetChange">
            <SelectTrigger
              class="h-9 min-w-44 max-w-xs px-2.5 text-[13px]"
              aria-label="选择题目追加位置"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-if="parsed.hasExplicitSections"
                :value="PARSED_SECTIONS_TARGET"
              >
                按识别的大题追加到末尾（{{ parsed.sections.length }} 个大题）
              </SelectItem>
              <SelectItem
                v-for="sec in sectionTargets"
                :key="sec.id"
                :value="sec.id"
              >
                追加到「{{ sec.label }}」末尾
              </SelectItem>
              <SelectItem :value="NEW_SECTION_TARGET">
                新建大题并追加到试卷末尾
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <DialogClose as-child>
            <Button type="button" variant="ghost" size="sm" class="min-h-9 px-3 text-[13px]">
              取消
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="primary"
            size="sm"
            class="min-h-9 px-4 text-[13px] font-medium"
            :disabled="parsed.items.length === 0"
            @click="confirmAppend"
          >
            <ClipboardPaste class="size-4" />
            {{
              parsed.questionCount > 0
                ? `识别并追加 ${parsed.questionCount} 道题`
                : '识别并追加'
            }}
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

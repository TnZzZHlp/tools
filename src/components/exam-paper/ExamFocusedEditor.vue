<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ClipboardPaste,
  Copy,
  FolderPlus,
  Layers,
  ListPlus,
  MoreHorizontal,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-vue-next'

import ExamKnowledgeInput from './ExamKnowledgeInput.vue'
import ExamRichEditor from './ExamRichEditor.vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useExamPaperContext, type OptionContainer } from '@/composables/useExamPaperEditor'
import { SECTION_PRESETS, type SectionPreset } from '@/lib/exam-paper/presets'
import {
  formatGroupDelimiter,
  splitEmbeddedOptions,
  toChineseNumeral,
} from '@/lib/exam-paper/render'
import { hasRichContent } from '@/lib/exam-paper/richText'
import {
  DIFFICULTY_LEVELS,
  type CompoundQuestionItem,
  type DifficultyLevel,
  type GroupDelimiterStyle,
  type SectionScoreMode,
} from '@/lib/exam-paper/types'

const emit = defineEmits<{
  openPaste: []
}>()

const editor = useExamPaperContext()

const pendingDeleteItem = ref<{
  sectionId: string
  itemId: string
  label: string
} | null>(null)

const PRIMARY_SYMBOLS: Array<{ label: string; text: string; title: string }> = [
  { label: '（ ）', text: '（ ）', title: '插入选择题括号' },
  { label: '____', text: '________', title: '插入填空下划线' },
  { label: '×', text: '×', title: '乘号' },
  { label: '÷', text: '÷', title: '除号' },
  { label: '±', text: '±', title: '正负号' },
]

const MORE_SYMBOLS: Array<{ label: string; text: string; title: string }> = [
  { label: '≤', text: '≤', title: '小于等于' },
  { label: '≥', text: '≥', title: '大于等于' },
  { label: '≠', text: '≠', title: '不等于' },
  { label: '≈', text: '≈', title: '约等于' },
  { label: '°', text: '°', title: '度数' },
  { label: '²', text: '²', title: '平方' },
  { label: '³', text: '³', title: '立方' },
  { label: 'α', text: 'α', title: '希腊字母 α' },
  { label: 'β', text: 'β', title: '希腊字母 β' },
  { label: 'π', text: 'π', title: '圆周率 π' },
  { label: '√', text: '√', title: '根号' },
  { label: '∞', text: '∞', title: '无穷大' },
]

const moreSymbolsOpen = ref(false)

interface RichEditorHandle {
  focus: () => void
  insertText: (text: string) => void
}

const standardStemRef = ref<RichEditorHandle | null>(null)
const compoundMotherStemRef = ref<RichEditorHandle | null>(null)
const subStemRef = ref<RichEditorHandle | null>(null)
const groupPassageRef = ref<RichEditorHandle | null>(null)
const groupChildStemRef = ref<RichEditorHandle | null>(null)

const sectionIndex = computed(() => {
  const sec = editor.activeSection.value
  if (!sec) return 0
  return Math.max(
    0,
    editor.doc.value.sections.findIndex((s) => s.id === sec.id),
  )
})

const isMultiChoiceSection = computed(() => {
  const title = editor.activeSection.value?.title ?? ''
  return /多选|多项/.test(title)
})

const isTrueFalseSection = computed(() => {
  const title = editor.activeSection.value?.title ?? ''
  return /判断/.test(title)
})

const isChoiceSection = computed(() => {
  const title = editor.activeSection.value?.title ?? ''
  return /选择/.test(title)
})

function handleSwitchNextSection(preset: SectionPreset) {
  editor.addSectionFromPreset(preset)
}

const activeCompoundSub = computed(() => {
  const item = editor.activeItem.value
  if (!item || item.kind !== 'compound') return null
  const idx = editor.selectedSubQuestionIndex.value
  return item.subQuestions[idx] ?? item.subQuestions[0] ?? null
})

const activeQuestionNumber = computed(() => {
  const item = editor.activeItem.value
  if (!item) return 0
  if (item.kind === 'group') {
    const child = editor.activeGroupChild.value
    return child ? (editor.numbering.value.questionNumbers.get(child.id) ?? 0) : 0
  }
  return editor.numbering.value.questionNumbers.get(item.id) ?? 0
})

const standardEmbeddedOptions = computed(() => {
  const item = editor.activeItem.value
  if (!item || item.kind !== 'standard' || item.options.length > 0) return null
  return splitEmbeddedOptions(item.stem)
})

const subEmbeddedOptions = computed(() => {
  const sub = activeCompoundSub.value
  if (!sub || sub.options.length > 0) return null
  return splitEmbeddedOptions(sub.stem)
})

const groupChildEmbeddedOptions = computed(() => {
  const child = editor.activeGroupChild.value
  if (!child || child.options.length > 0) return null
  return splitEmbeddedOptions(child.stem)
})

watch(
  () => editor.focusStemTick.value,
  async () => {
    await nextTick()
    const item = editor.activeItem.value
    const target =
      item?.kind === 'compound'
        ? compoundMotherStemRef.value
        : item?.kind === 'group'
          ? (groupChildStemRef.value ?? groupPassageRef.value)
          : standardStemRef.value
    target?.focus()
  },
)

function handleGlobalShortcut(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    editor.addNextQuestion()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalShortcut)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalShortcut)
})

function updateSectionScoreMode(value: unknown) {
  const sec = editor.activeSection.value
  if (!sec) return
  if (value === 'uniform' || value === 'per-question' || value === 'none') {
    editor.setSectionScoreMode(sec.id, value satisfies SectionScoreMode)
  }
}

function updateSectionUniformScore(raw: string | number) {
  const sec = editor.activeSection.value
  if (!sec) return
  const text = String(raw).trim()
  if (!text) {
    editor.setSectionUniformScore(sec.id, undefined)
    return
  }
  const num = Number(text)
  editor.setSectionUniformScore(sec.id, Number.isFinite(num) && num > 0 ? num : undefined)
}

function parsePositiveScore(raw: string | number): number | undefined {
  const text = String(raw).trim()
  if (!text) return undefined
  const num = Number(text)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

function insertSymbolIntoText(
  currentValue: string,
  symbol: string,
  refTarget: RichEditorHandle | null,
  applyValue: (next: string) => void,
) {
  if (refTarget) {
    refTarget.insertText(symbol)
    return
  }
  applyValue(currentValue + symbol)
}

function requestRemoveActiveItem(sectionId: string, itemId: string, hasContent: boolean, label: string) {
  if (!hasContent) {
    editor.removeItem(sectionId, itemId)
    return
  }
  pendingDeleteItem.value = { sectionId, itemId, label }
}

function confirmRemoveActiveItem() {
  if (!pendingDeleteItem.value) return
  editor.removeItem(pendingDeleteItem.value.sectionId, pendingDeleteItem.value.itemId)
  pendingDeleteItem.value = null
}

function applySplitOptions(
  target: OptionContainer & { stem: string },
  split: { stem: string; options: OptionContainer['options'] } | null,
) {
  if (!split) return
  editor.pushUndoSnapshot()
  target.stem = split.stem
  target.options = split.options.map((opt) => ({ ...opt }))
}

function onOptionEnterKey(target: OptionContainer, index: number) {
  if (index === target.options.length - 1) {
    editor.addSingleOption(target)
  }
}

function isOptionAnswerSelected(answer: string, label: string): boolean {
  const cleanLabel = label.trim().toUpperCase()
  if (!cleanLabel) return false
  const cleanAns = answer.trim().toUpperCase()
  if (!isMultiChoiceSection.value) {
    return cleanAns === cleanLabel
  }
  return cleanAns.includes(cleanLabel)
}

function itemIndexInSection(itemId: string): number {
  const sec = editor.activeSection.value
  if (!sec) return -1
  return sec.items.findIndex((it) => it.id === itemId)
}

function setCompoundDifficulty(item: CompoundQuestionItem, level: DifficultyLevel | '') {
  editor.setDifficulty(item, level)
}

function setGroupDelimiter(style: GroupDelimiterStyle) {
  const item = editor.activeItem.value
  if (item?.kind === 'group') {
    editor.setGroupDelimiterStyle(item, style)
  }
}

const GROUP_DELIMITER_OPTIONS: Array<{ value: GroupDelimiterStyle; label: string }> = [
  { value: 'chinese-paren', label: '（一）' },
  { value: 'chinese-section', label: '第一节' },
  { value: 'uppercase-letter', label: 'A / B' },
]
</script>

<template>
  <section
    class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel border border-line bg-raised"
    aria-label="试题聚焦编辑区"
  >
    <!-- Zone 1: Pinned Active Section Bar -->
    <div
      v-if="editor.activeSection.value"
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3.5 py-2.5"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="hidden shrink-0 text-[12px] font-medium text-ink-muted sm:inline">大题标题</span>
        <Badge variant="neutral" class="shrink-0 font-semibold">
          {{ toChineseNumeral(sectionIndex + 1) }}、
        </Badge>
        <Input
          :model-value="editor.activeSection.value.title"
          :invalid="!editor.activeSection.value.title.trim()"
          class="h-8 min-w-28 max-w-44 px-2.5 text-[13px] font-medium"
          placeholder="大题标题，如：选择题"
          aria-label="当前大题标题"
          @update:model-value="
            (v) =>
              editor.activeSection.value &&
              editor.setSectionTitle(editor.activeSection.value.id, String(v))
          "
        />

        <Select
          :model-value="editor.activeSection.value.scoreMode"
          @update:model-value="updateSectionScoreMode"
        >
          <SelectTrigger class="h-8 w-32 px-2 text-[12px]" aria-label="大题计分方式">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="uniform">每小题统一分值</SelectItem>
            <SelectItem value="per-question">逐题单独标分</SelectItem>
            <SelectItem value="none">不标分值</SelectItem>
          </SelectContent>
        </Select>

        <div
          v-if="editor.activeSection.value.scoreMode === 'uniform'"
          class="flex items-center gap-1"
        >
          <Input
            type="number"
            min="0.5"
            step="0.5"
            placeholder="分值"
            class="h-8 w-16 px-2 text-center font-mono text-[12px]"
            aria-label="每小题分值"
            :model-value="editor.activeSection.value.scorePerQuestion ?? ''"
            @update:model-value="updateSectionUniformScore"
          />
          <span class="text-[12px] text-ink-muted">分</span>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-8 px-2.5 text-[12px]"
          title="粘贴 1 道或多道题目自动识别并追加到当前大题"
          @click="emit('openPaste')"
        >
          <ClipboardPaste class="size-3.5" />
          <span>粘贴识题</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button type="button" variant="ghost" size="sm" class="min-h-8 px-2.5 text-[12px] text-ink-muted">
              <Plus class="size-3.5" />
              <span>特殊题型</span>
              <ChevronDown class="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-56">
            <DropdownMenuItem
              class="py-2 text-[13px]"
              @select="editor.addItem(editor.activeSection.value.id, 'compound')"
            >
              <Layers class="size-4 text-ink-muted" />
              <span>含多问大题（第(1)(2)问）</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              class="py-2 text-[13px]"
              @select="editor.addItem(editor.activeSection.value.id, 'group')"
            >
              <FolderPlus class="size-4 text-ink-muted" />
              <span>材料/案例题（共用一段材料）</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <!-- Zone 2: Scrollable Focused Item Body -->
    <div class="min-h-0 flex-1 overflow-y-auto p-4">
      <div
        v-if="!editor.activeSection.value"
        class="flex h-full min-h-60 flex-col items-center justify-center gap-3 text-center text-ink-muted"
      >
        <p class="text-[15px] font-medium text-ink">请先添加一个大题开始出卷</p>
        <p class="text-[13px]">点击左侧目录底部的“添加新大题”，选择您要出的题型。</p>
      </div>

      <div
        v-else-if="editor.activeSection.value.items.length === 0 || !editor.activeItem.value"
        class="flex h-full min-h-64 flex-col items-center justify-center gap-3 rounded-control border border-dashed border-line bg-surface p-6 text-center"
      >
        <p class="text-[15px] font-medium text-ink">
          “{{ editor.activeSection.value.title || '当前大题' }}”还没有题目
        </p>
        <p class="text-[13px] text-ink-muted">点击下方按钮添加第 1 道题，写完一题再加下一题：</p>
        <div class="flex flex-wrap justify-center gap-2 pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            class="min-h-9 px-3.5 text-[13px]"
            @click="editor.addItem(editor.activeSection.value.id, 'standard')"
          >
            <Plus class="size-4" />
            添加普通题
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="min-h-9 px-3.5 text-[13px]"
            @click="emit('openPaste')"
          >
            <ClipboardPaste class="size-4" />
            粘贴识别题目
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="min-h-9 px-3.5 text-[13px]"
            @click="editor.addItem(editor.activeSection.value.id, 'compound')"
          >
            <Layers class="size-4" />
            添加含多问大题
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            class="min-h-9 px-3.5 text-[13px]"
            @click="editor.addItem(editor.activeSection.value.id, 'group')"
          >
            <FolderPlus class="size-4" />
            添加材料/案例题
          </Button>
        </div>
      </div>

      <!-- Focused Standard Question -->
      <div v-else-if="editor.activeItem.value.kind === 'standard'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <Badge variant="accent" class="px-2.5 py-0.5 font-mono text-[13px] tabular-nums">
              第 {{ activeQuestionNumber }} 题
            </Badge>

            <div
              v-if="editor.activeSection.value.scoreMode === 'per-question'"
              class="flex items-center gap-1"
            >
              <Label for="focused-q-score" class="text-[13px] text-ink-muted">本题</Label>
              <Input
                id="focused-q-score"
                type="number"
                min="0.5"
                step="0.5"
                placeholder="分值"
                class="h-8 w-18 px-2 text-center font-mono text-[13px]"
                :model-value="editor.activeItem.value.score ?? ''"
                @update:model-value="
                  (v) => {
                    if (editor.activeItem.value?.kind === 'standard') {
                      editor.activeItem.value.score = parsePositiveScore(v)
                    }
                  }
                "
              />
              <span class="text-[13px] text-ink-muted">分</span>
            </div>
          </div>

          <div class="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-8 px-2 text-[12px] text-ink-muted"
                  aria-label="本题更多操作"
                >
                  <MoreHorizontal class="size-4" />
                  <span>更多</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-48">
                <DropdownMenuItem
                  :disabled="itemIndexInSection(editor.activeItem.value.id) <= 0"
                  @select="
                    editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, -1)
                  "
                >
                  <ArrowUp class="size-4 text-ink-muted" />
                  <span>上移一题</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  :disabled="
                    itemIndexInSection(editor.activeItem.value.id) >=
                    editor.activeSection.value.items.length - 1
                  "
                  @select="
                    editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, 1)
                  "
                >
                  <ArrowDown class="size-4 text-ink-muted" />
                  <span>下移一题</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  @select="
                    editor.duplicateItem(editor.activeSection.value.id, editor.activeItem.value.id)
                  "
                >
                  <Copy class="size-4 text-ink-muted" />
                  <span>复制这一题</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  @select="
                    editor.convertStandardToCompound(
                      editor.activeSection.value.id,
                      editor.activeItem.value.id,
                    )
                  "
                >
                  <Layers class="size-4 text-ink-muted" />
                  <span>拆分为多个小问</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-8 px-2 text-[12px] text-danger hover:text-danger"
              title="删除当前题目"
              aria-label="删除当前题目"
              @click="
                requestRemoveActiveItem(
                  editor.activeSection.value.id,
                  editor.activeItem.value.id,
                  editor.activeItem.value.stem.trim().length > 0,
                  `第 ${activeQuestionNumber} 题`,
                )
              "
            >
              <Trash2 class="size-4" />
              <span>删除</span>
            </Button>
          </div>
        </div>

        <!-- Stem -->
        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Label for="focused-standard-stem" class="text-[14px] font-medium">题目内容</Label>
            <div class="flex flex-wrap items-center gap-1" aria-label="常用符号快捷插入">
              <button
                v-for="sym in PRIMARY_SYMBOLS"
                :key="sym.label"
                type="button"
                :title="sym.title"
                class="inline-flex h-7 min-w-7 items-center justify-center rounded-[6px] border border-line bg-surface px-1.5 text-[12px] text-ink transition-colors hover:border-ink/40 hover:bg-control"
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  insertSymbolIntoText(
                    editor.activeItem.value.stem,
                    sym.text,
                    standardStemRef,
                    (next) => {
                      if (editor.activeItem.value?.kind === 'standard') {
                        editor.activeItem.value.stem = next
                      }
                    },
                  )
                "
              >
                {{ sym.label }}
              </button>
              <Popover v-model:open="moreSymbolsOpen">
                <PopoverTrigger as-child>
                  <button
                    type="button"
                    class="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-line bg-surface px-2 text-[12px] text-ink-muted transition-colors hover:border-ink/40 hover:bg-control hover:text-ink"
                  >
                    <span>更多符号</span>
                    <ChevronDown class="size-3" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" class="w-64 p-2.5">
                  <div class="grid grid-cols-6 gap-1.5">
                    <button
                      v-for="sym in MORE_SYMBOLS"
                      :key="sym.label"
                      type="button"
                      :title="sym.title"
                      class="inline-flex h-8 items-center justify-center rounded-[6px] border border-line bg-surface text-[13px] text-ink transition-colors hover:border-ink/40 hover:bg-control"
                      @click="
                        editor.activeItem.value?.kind === 'standard' &&
                        insertSymbolIntoText(
                          editor.activeItem.value.stem,
                          sym.text,
                          standardStemRef,
                          (next) => {
                            if (editor.activeItem.value?.kind === 'standard') {
                              editor.activeItem.value.stem = next
                            }
                          },
                        );
                        moreSymbolsOpen = false
                      "
                    >
                      {{ sym.label }}
                    </button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <ExamRichEditor
            id="focused-standard-stem"
            ref="standardStemRef"
            v-model="editor.activeItem.value.stem"
            :invalid="!hasRichContent(editor.activeItem.value.stem)"
            min-height-class="min-h-28"
            placeholder="请在这里输入或粘贴题目内容（支持保留波浪线、着重号、加粗、上下标、图片、表格等格式）…"
          />

          <div
            v-if="standardEmbeddedOptions"
            class="flex flex-wrap items-center justify-between gap-2 rounded-control border border-accent/40 bg-surface px-3 py-2 text-[13px]"
          >
            <span class="text-ink">
              <Wand2 class="mr-1 inline size-4 text-accent" />
              检测到您粘贴了 {{ standardEmbeddedOptions.options.length }} 个选项，是否自动分好？
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              class="min-h-8 px-3 text-[12px]"
              @click="
                editor.activeItem.value?.kind === 'standard' &&
                applySplitOptions(editor.activeItem.value, standardEmbeddedOptions)
              "
            >
              一键自动分开
            </Button>
          </div>
        </div>

        <!-- Options (shown cleanly for choice questions or when options exist; non-choice questions only show a subtle link) -->
        <div
          v-if="editor.activeItem.value.options.length > 0 || isChoiceSection"
          class="space-y-2.5 rounded-control border border-line bg-surface p-3.5"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[13px] font-medium text-ink">选项内容</span>
            <div class="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                class="min-h-8 px-2.5 text-[12px]"
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  editor.addPresetOptions(editor.activeItem.value)
                "
              >
                <Plus class="size-3.5" />
                {{
                  editor.activeItem.value.options.length === 0 ? '添加 A/B/C/D 选项' : '再加一个选项'
                }}
              </Button>
              <Button
                v-if="editor.activeItem.value.options.length > 0"
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-8 px-2 text-[12px] text-ink-muted hover:text-danger"
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  editor.clearOptions(editor.activeItem.value)
                "
              >
                清空选项
              </Button>
            </div>
          </div>

          <div v-if="editor.activeItem.value.options.length > 0" class="space-y-2">
            <div
              v-for="(opt, optIdx) in editor.activeItem.value.options"
              :key="optIdx"
              class="flex items-center gap-2"
            >
              <Input
                v-model="opt.label"
                class="h-9 w-12 shrink-0 bg-raised px-1.5 text-center font-mono text-[13px] font-medium"
                aria-label="选项序号"
              />
              <ExamRichEditor
                v-model="opt.text"
                mode="inline"
                class="min-w-0 flex-1"
                :placeholder="`输入或粘贴选项 ${opt.label} 内容`"
                @enter="
                  editor.activeItem.value?.kind === 'standard' &&
                  onOptionEnterKey(editor.activeItem.value, optIdx)
                "
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-8 w-8 shrink-0 px-0 text-ink-muted hover:text-danger"
                aria-label="删除选项"
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  editor.removeOptionAt(editor.activeItem.value, optIdx)
                "
              >
                <Trash2 class="size-4" />
              </Button>
            </div>
          </div>
        </div>
        <div v-else class="flex justify-start">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-8 px-2 text-[12px] text-ink-muted"
            @click="
              editor.activeItem.value?.kind === 'standard' &&
              editor.addPresetOptions(editor.activeItem.value)
            "
          >
            <Plus class="size-3.5" />
            这道题需要选项？点此添加 A/B/C/D
          </Button>
        </div>

        <!-- Answer (with 1-click Option Pills when options exist) -->
        <div
          v-if="editor.advancedFields.value.answer"
          class="space-y-1.5 rounded-control border border-line bg-surface p-3"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Label for="focused-standard-ans" class="text-[12px]">【答案】（选填）</Label>
            <div
              v-if="editor.activeItem.value.options.length > 0"
              class="flex flex-wrap items-center gap-1"
            >
              <span class="mr-0.5 text-[12px] text-ink-muted">快捷点选：</span>
              <button
                v-for="opt in editor.activeItem.value.options"
                :key="opt.label"
                type="button"
                class="inline-flex h-7 min-w-7 items-center justify-center rounded-[6px] border px-2 font-mono text-[12px] font-medium transition-colors"
                :class="
                  isOptionAnswerSelected(editor.activeItem.value.answer, opt.label)
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink hover:border-ink/40'
                "
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  (editor.activeItem.value.answer = editor.toggleChoiceAnswer(
                    editor.activeItem.value.answer,
                    opt.label,
                    isMultiChoiceSection,
                  ))
                "
              >
                {{ opt.label }}
              </button>
            </div>
            <div v-else-if="isTrueFalseSection" class="flex flex-wrap items-center gap-1.5">
              <span class="mr-0.5 text-[12px] text-ink-muted">快捷点选：</span>
              <button
                v-for="tf in [
                  { label: '正确（√）', value: '正确' },
                  { label: '错误（×）', value: '错误' },
                ]"
                :key="tf.value"
                type="button"
                class="inline-flex h-7 items-center justify-center rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors"
                :class="
                  editor.activeItem.value.answer.trim() === tf.value
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink hover:border-ink/40'
                "
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  (editor.activeItem.value.answer =
                    editor.activeItem.value.answer.trim() === tf.value ? '' : tf.value)
                "
              >
                {{ tf.label }}
              </button>
            </div>
          </div>
          <ExamRichEditor
            id="focused-standard-ans"
            v-model="editor.activeItem.value.answer"
            min-height-class="min-h-11"
            placeholder="留空则不输出【答案】标签…"
          />
        </div>

        <!-- Difficulty 1-Click Segmented Pills -->
        <div
          v-if="editor.advancedFields.value.difficulty"
          class="space-y-1.5 rounded-control border border-line bg-surface p-3"
        >
          <span class="block text-[12px] font-medium text-ink">【难度】（选填）</span>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="题目难度">
            <button
              type="button"
              class="rounded-full border px-3 py-1 text-[12px] transition-colors"
              :class="
                editor.activeItem.value.difficulty === ''
                  ? 'border-ink bg-ink text-surface'
                  : 'border-line bg-raised text-ink-muted hover:text-ink'
              "
              @click="
                editor.activeItem.value?.kind === 'standard' &&
                editor.setDifficulty(editor.activeItem.value, '')
              "
            >
              不设
            </button>
            <button
              v-for="level in DIFFICULTY_LEVELS"
              :key="level"
              type="button"
              class="rounded-full border px-3 py-1 text-[12px] transition-colors"
              :class="
                editor.activeItem.value.difficulty === level
                  ? 'border-ink bg-ink text-surface'
                  : 'border-line bg-raised text-ink-muted hover:text-ink'
              "
              @click="
                editor.activeItem.value?.kind === 'standard' &&
                editor.setDifficulty(editor.activeItem.value, level)
              "
            >
              {{ level }}
            </button>
          </div>
        </div>

        <!-- Knowledge Points Chip Input -->
        <div
          v-if="editor.advancedFields.value.knowledge"
          class="space-y-1.5 rounded-control border border-line bg-surface p-3"
        >
          <Label for="focused-standard-kp" class="text-[12px]">【知识点】（选填）</Label>
          <ExamKnowledgeInput
            v-model="editor.activeItem.value.knowledgePoints"
            input-id="focused-standard-kp"
            :suggestions="editor.paperKnowledgePoints.value"
          />
        </div>

        <!-- Analysis & Steps -->
        <div
          v-if="editor.advancedFields.value.analysis"
          class="space-y-2 rounded-control border border-line bg-surface p-3"
        >
          <div class="flex items-center justify-between gap-2">
            <Label for="focused-standard-ana" class="text-[12px]">【解析】（选填）</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 px-2 text-[12px]"
              @click="
                editor.activeItem.value?.kind === 'standard' &&
                editor.addStep(editor.activeItem.value.steps)
              "
            >
              <ListPlus class="size-3.5" />
              添加解题步骤
            </Button>
          </div>
          <ExamRichEditor
            id="focused-standard-ana"
            v-model="editor.activeItem.value.analysis"
            min-height-class="min-h-16"
            placeholder="留空则不输出【解析】标签…"
          />

          <div v-if="editor.activeItem.value.steps.length > 0" class="space-y-1.5 pt-1">
            <div
              v-for="(_step, stepIdx) in editor.activeItem.value.steps"
              :key="stepIdx"
              class="flex items-start gap-2"
            >
              <Badge variant="outline" class="mt-2 shrink-0 font-mono text-[11px]">
                步骤{{ stepIdx + 1 }}
              </Badge>
              <ExamRichEditor
                :model-value="editor.activeItem.value.steps[stepIdx] ?? ''"
                mode="inline"
                class="min-w-0 flex-1"
                :placeholder="`输入【步骤${stepIdx + 1}】内容…`"
                @update:model-value="
                  (v) => {
                    if (editor.activeItem.value?.kind === 'standard') {
                      editor.activeItem.value.steps[stepIdx] = v
                    }
                  }
                "
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="mt-1 min-h-7 w-7 shrink-0 px-0 text-ink-muted hover:text-danger"
                aria-label="删除步骤"
                @click="
                  editor.activeItem.value?.kind === 'standard' &&
                  editor.removeStepAt(editor.activeItem.value.steps, stepIdx)
                "
              >
                <Trash2 class="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <!-- Focused Compound Question -->
      <div v-else-if="editor.activeItem.value.kind === 'compound'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <Badge variant="accent" class="font-mono tabular-nums">
              第 {{ activeQuestionNumber }} 题
            </Badge>
            <Badge variant="outline">
              含多问大题 · {{ editor.activeItem.value.subQuestions.length }} 问
            </Badge>

            <div
              v-if="editor.activeSection.value.scoreMode === 'per-question'"
              class="flex items-center gap-1"
            >
              <Label for="focused-cq-score" class="text-[12px] text-ink-muted">本题</Label>
              <Input
                id="focused-cq-score"
                type="number"
                min="0.5"
                step="0.5"
                placeholder="分值"
                class="h-7 w-18 px-2 text-center font-mono text-[12px]"
                :model-value="editor.activeItem.value.score ?? ''"
                @update:model-value="
                  (v) => {
                    if (editor.activeItem.value?.kind === 'compound') {
                      editor.activeItem.value.score = parsePositiveScore(v)
                    }
                  }
                "
              />
              <span class="text-[12px] text-ink-muted">分</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              :disabled="itemIndexInSection(editor.activeItem.value.id) <= 0"
              aria-label="上移当前题目"
              @click="
                editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, -1)
              "
            >
              <ArrowUp class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              :disabled="
                itemIndexInSection(editor.activeItem.value.id) >=
                editor.activeSection.value.items.length - 1
              "
              aria-label="下移当前题目"
              @click="editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, 1)"
            >
              <ArrowDown class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              aria-label="复制当前题目"
              @click="
                editor.duplicateItem(editor.activeSection.value.id, editor.activeItem.value.id)
              "
            >
              <Copy class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-8 w-8 px-0 text-danger hover:text-danger"
              title="删除当前题目"
              aria-label="删除当前题目"
              @click="
                requestRemoveActiveItem(
                  editor.activeSection.value.id,
                  editor.activeItem.value.id,
                  editor.activeItem.value.stem.trim().length > 0 ||
                    editor.activeItem.value.subQuestions.some((s) => s.stem.trim().length > 0),
                  `第 ${activeQuestionNumber} 题（含 ${editor.activeItem.value.subQuestions.length} 个小问）`,
                )
              "
            >
              <Trash2 class="size-4" />
            </Button>
          </div>
        </div>

        <!-- Mother Stem -->
        <div class="space-y-1.5">
          <Label for="focused-compound-stem" class="text-[12px]">母题题干</Label>
          <ExamRichEditor
            id="focused-compound-stem"
            ref="compoundMotherStemRef"
            v-model="editor.activeItem.value.stem"
            :invalid="!hasRichContent(editor.activeItem.value.stem)"
            min-height-class="min-h-20"
            placeholder="输入或粘贴子母题公共题干或背景条件…"
          />
        </div>

        <!-- Overall Taxonomy (Controlled by Advanced Settings) -->
        <div
          v-if="editor.advancedFields.value.difficulty || editor.advancedFields.value.knowledge"
          class="space-y-2"
        >
          <div
            v-if="editor.advancedFields.value.difficulty"
            class="space-y-2 rounded-control border border-line bg-surface p-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="block text-[12px] font-medium text-ink">【难度】（选填，整体）</span>
              <span class="text-[11px] text-ink-muted">
                子题使用（1）（2）编号，不占用全卷大题号
              </span>
            </div>
            <div class="flex flex-wrap gap-1.5" role="group" aria-label="子母题整体难度">
              <button
                type="button"
                class="rounded-full border px-2.5 py-0.5 text-[12px] transition-colors"
                :class="
                  editor.activeItem.value.difficulty === ''
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink-muted hover:text-ink'
                "
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  setCompoundDifficulty(editor.activeItem.value, '')
                "
              >
                不设难度
              </button>
              <button
                v-for="level in DIFFICULTY_LEVELS"
                :key="level"
                type="button"
                class="rounded-full border px-2.5 py-0.5 text-[12px] transition-colors"
                :class="
                  editor.activeItem.value.difficulty === level
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink-muted hover:text-ink'
                "
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  setCompoundDifficulty(editor.activeItem.value, level)
                "
              >
                {{ level }}
              </button>
            </div>
          </div>

          <div
            v-if="editor.advancedFields.value.knowledge"
            class="space-y-2 rounded-control border border-line bg-surface p-3"
          >
            <Label for="focused-compound-kp" class="text-[12px]">【知识点】（选填，整体）</Label>
            <ExamKnowledgeInput
              v-model="editor.activeItem.value.knowledgePoints"
              input-id="focused-compound-kp"
              :suggestions="editor.paperKnowledgePoints.value"
              placeholder="输入子母题整体知识点…"
            />
          </div>
        </div>

        <!-- Sub-question Pill Tab Strip -->
        <div class="space-y-3 rounded-control border border-line bg-surface p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="(_sub, subIdx) in editor.activeItem.value.subQuestions"
                :key="_sub.id"
                type="button"
                class="rounded-[8px] border px-2.5 py-1 font-mono text-[12px] font-medium transition-colors"
                :class="
                  editor.selectedSubQuestionIndex.value === subIdx
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink-muted hover:text-ink'
                "
                @click="editor.selectedSubQuestionIndex.value = subIdx"
              >
                （{{ subIdx + 1 }}）
              </button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                class="min-h-7 px-2 text-[12px]"
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  editor.addSubQuestion(editor.activeItem.value)
                "
              >
                <Plus class="size-3.5" />
                添加子题
              </Button>
            </div>

            <div v-if="activeCompoundSub" class="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-7 w-7 px-0"
                :disabled="editor.selectedSubQuestionIndex.value <= 0"
                aria-label="上移子题"
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  editor.moveSubQuestion(
                    editor.activeItem.value,
                    editor.selectedSubQuestionIndex.value,
                    -1,
                  )
                "
              >
                <ArrowUp class="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-7 w-7 px-0"
                :disabled="
                  editor.selectedSubQuestionIndex.value >=
                  editor.activeItem.value.subQuestions.length - 1
                "
                aria-label="下移子题"
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  editor.moveSubQuestion(
                    editor.activeItem.value,
                    editor.selectedSubQuestionIndex.value,
                    1,
                  )
                "
              >
                <ArrowDown class="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-h-7 w-7 px-0 text-danger hover:text-danger"
                aria-label="删除子题"
                @click="
                  editor.activeItem.value?.kind === 'compound' &&
                  editor.removeSubQuestion(
                    editor.activeItem.value,
                    editor.selectedSubQuestionIndex.value,
                  )
                "
              >
                <Trash2 class="size-3.5" />
              </Button>
            </div>
          </div>

          <div
            v-if="activeCompoundSub"
            class="space-y-3 rounded-control border border-line bg-raised p-3"
          >
            <div class="space-y-1.5">
              <Label for="focused-sub-stem" class="text-[12px]">
                子题（{{ editor.selectedSubQuestionIndex.value + 1 }}）题干
              </Label>
              <ExamRichEditor
                id="focused-sub-stem"
                ref="subStemRef"
                v-model="activeCompoundSub.stem"
                :invalid="!hasRichContent(activeCompoundSub.stem)"
                min-height-class="min-h-16"
                :placeholder="`输入或粘贴第（${editor.selectedSubQuestionIndex.value + 1}）问内容…`"
              />
              <div
                v-if="subEmbeddedOptions"
                class="flex flex-wrap items-center justify-between gap-2 rounded-control border border-accent/40 bg-surface px-3 py-1.5 text-[12px]"
              >
                <span>检测到 {{ subEmbeddedOptions.options.length }} 个选项</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  class="min-h-6 px-2 text-[11px]"
                  @click="
                    activeCompoundSub && applySplitOptions(activeCompoundSub, subEmbeddedOptions)
                  "
                >
                  拆分到选项栏
                </Button>
              </div>
            </div>

            <!-- Sub Options -->
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-[12px] text-ink-muted">子题选项（选填）</span>
                <div class="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="min-h-7 px-2 text-[12px]"
                    @click="activeCompoundSub && editor.addPresetOptions(activeCompoundSub)"
                  >
                    <Plus class="size-3.5" />
                    {{ activeCompoundSub.options.length === 0 ? '添加 A/B/C/D 选项' : '添加选项' }}
                  </Button>
                </div>
              </div>

              <div v-if="activeCompoundSub.options.length > 0" class="space-y-1.5">
                <div
                  v-for="(opt, optIdx) in activeCompoundSub.options"
                  :key="optIdx"
                  class="flex items-center gap-1.5"
                >
                  <Input
                    v-model="opt.label"
                    class="h-8 w-11 shrink-0 bg-surface px-1.5 text-center font-mono text-[12px]"
                  />
                  <ExamRichEditor
                    v-model="opt.text"
                    mode="inline"
                    class="min-w-0 flex-1"
                    :placeholder="`选项 ${opt.label}`"
                    @enter="activeCompoundSub && onOptionEnterKey(activeCompoundSub, optIdx)"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="min-h-7 w-7 shrink-0 px-0 text-ink-muted hover:text-danger"
                    @click="activeCompoundSub && editor.removeOptionAt(activeCompoundSub, optIdx)"
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            <!-- Sub Answer -->
            <div v-if="editor.advancedFields.value.answer" class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <Label for="focused-sub-ans" class="text-[12px]">【答案】（子题选填）</Label>
                <div
                  v-if="activeCompoundSub.options.length > 0"
                  class="flex flex-wrap items-center gap-1"
                >
                  <button
                    v-for="opt in activeCompoundSub.options"
                    :key="opt.label"
                    type="button"
                    class="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border px-1.5 font-mono text-[11px] font-medium transition-colors"
                    :class="
                      isOptionAnswerSelected(activeCompoundSub.answer, opt.label)
                        ? 'border-ink bg-ink text-surface'
                        : 'border-line bg-surface text-ink hover:border-ink/40'
                    "
                    @click="
                      activeCompoundSub &&
                      (activeCompoundSub.answer = editor.toggleChoiceAnswer(
                        activeCompoundSub.answer,
                        opt.label,
                        isMultiChoiceSection,
                      ))
                    "
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
              <ExamRichEditor
                id="focused-sub-ans"
                v-model="activeCompoundSub.answer"
                min-height-class="min-h-11"
                placeholder="输入该子题答案…"
              />
            </div>

            <!-- Sub Analysis & Steps -->
            <div v-if="editor.advancedFields.value.analysis" class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <Label for="focused-sub-ana" class="text-[12px]">【解析】（子题选填）</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-7 px-2 text-[12px]"
                  @click="activeCompoundSub && editor.addStep(activeCompoundSub.steps)"
                >
                  <ListPlus class="size-3.5" />
                  添加步骤
                </Button>
              </div>
              <ExamRichEditor
                id="focused-sub-ana"
                v-model="activeCompoundSub.analysis"
                min-height-class="min-h-14"
                placeholder="输入该子题解析…"
              />

              <div v-if="activeCompoundSub.steps.length > 0" class="space-y-1.5 pt-1">
                <div
                  v-for="(_step, stepIdx) in activeCompoundSub.steps"
                  :key="stepIdx"
                  class="flex items-start gap-2"
                >
                  <Badge variant="outline" class="mt-2 shrink-0 font-mono text-[11px]">
                    步骤{{ stepIdx + 1 }}
                  </Badge>
                  <ExamRichEditor
                    :model-value="activeCompoundSub.steps[stepIdx] ?? ''"
                    mode="inline"
                    class="min-w-0 flex-1"
                    :placeholder="`输入子题步骤${stepIdx + 1}…`"
                    @update:model-value="
                      (v) => {
                        if (activeCompoundSub) {
                          activeCompoundSub.steps[stepIdx] = v
                        }
                      }
                    "
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="mt-1 min-h-7 w-7 shrink-0 px-0 text-ink-muted hover:text-danger"
                    @click="
                      activeCompoundSub && editor.removeStepAt(activeCompoundSub.steps, stepIdx)
                    "
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Focused Question Group -->
      <div v-else-if="editor.activeItem.value.kind === 'group'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <Badge variant="accent-alt" class="font-mono">
              题组
              {{
                formatGroupDelimiter(
                  editor.activeItem.value.delimiterStyle,
                  editor.numbering.value.groupIndexes.get(editor.activeItem.value.id) ?? 1,
                )
              }}
            </Badge>

            <div class="inline-flex rounded-[8px] border border-line bg-surface p-0.5">
              <button
                v-for="delimOpt in GROUP_DELIMITER_OPTIONS"
                :key="delimOpt.value"
                type="button"
                class="rounded-[6px] px-2 py-0.5 text-[11px] transition-colors"
                :class="
                  editor.activeItem.value.delimiterStyle === delimOpt.value
                    ? 'bg-ink text-surface'
                    : 'text-ink-muted hover:text-ink'
                "
                @click="setGroupDelimiter(delimOpt.value)"
              >
                {{ delimOpt.label }}
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              :disabled="itemIndexInSection(editor.activeItem.value.id) <= 0"
              aria-label="上移题组"
              @click="
                editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, -1)
              "
            >
              <ArrowUp class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              :disabled="
                itemIndexInSection(editor.activeItem.value.id) >=
                editor.activeSection.value.items.length - 1
              "
              aria-label="下移题组"
              @click="editor.moveItem(editor.activeSection.value.id, editor.activeItem.value.id, 1)"
            >
              <ArrowDown class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-7 w-7 px-0"
              aria-label="复制题组"
              @click="
                editor.duplicateItem(editor.activeSection.value.id, editor.activeItem.value.id)
              "
            >
              <Copy class="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-8 w-8 px-0 text-danger hover:text-danger"
              title="删除该材料/案例题"
              aria-label="删除题组"
              @click="
                requestRemoveActiveItem(
                  editor.activeSection.value.id,
                  editor.activeItem.value.id,
                  editor.activeItem.value.passage.trim().length > 0 ||
                    editor.activeItem.value.questions.some((q) => q.stem.trim().length > 0),
                  `该材料/案例题（含 ${editor.activeItem.value.questions.length} 道小题）`,
                )
              "
            >
              <Trash2 class="size-4" />
            </Button>
          </div>
        </div>

        <!-- Required Passage -->
        <div class="space-y-1.5">
          <Label for="focused-group-passage" class="text-[12px]">
            题组题干内容（材料正文，必填）
          </Label>
          <ExamRichEditor
            id="focused-group-passage"
            ref="groupPassageRef"
            v-model="editor.activeItem.value.passage"
            :invalid="!hasRichContent(editor.activeItem.value.passage)"
            min-height-class="min-h-24"
            placeholder="请输入或粘贴阅读理解短文、完形填空材料或综合题共用材料（不能为空）…"
          />
          <p v-if="!hasRichContent(editor.activeItem.value.passage)" class="text-[12px] text-danger">
            题组题干内容不能为空（模板硬性要求）。
          </p>
        </div>

        <!-- Group Child Selector Strip -->
        <div class="space-y-3 rounded-control border border-line bg-surface p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="child in editor.activeItem.value.questions"
                :key="child.id"
                type="button"
                class="rounded-[8px] border px-2.5 py-1 font-mono text-[12px] font-medium transition-colors"
                :class="
                  editor.activeGroupChild.value?.id === child.id
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-raised text-ink-muted hover:text-ink'
                "
                @click="
                  editor.activeSection.value &&
                  editor.activeItem.value &&
                  editor.selectItem(
                    editor.activeSection.value.id,
                    editor.activeItem.value.id,
                    child.id,
                  )
                "
              >
                第 {{ editor.numbering.value.questionNumbers.get(child.id) ?? '?' }} 题
              </button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                class="min-h-7 px-2 text-[12px]"
                @click="
                  editor.activeItem.value?.kind === 'group' &&
                  editor.addGroupChild(editor.activeItem.value, editor.activeGroupChild.value?.id)
                "
              >
                <Plus class="size-3.5" />
                添加题组小题
              </Button>
            </div>

            <span
              v-if="editor.advancedFields.value.difficulty || editor.advancedFields.value.knowledge"
              class="text-[11px] text-ink-muted"
            >
              题组小题不支持【难度】【知识点】
            </span>
          </div>

          <div
            v-if="editor.activeGroupChild.value"
            class="space-y-3 rounded-control border border-line bg-raised p-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Badge variant="accent" class="font-mono tabular-nums">
                  第 {{ activeQuestionNumber }} 题
                </Badge>
                <div
                  v-if="editor.activeSection.value.scoreMode === 'per-question'"
                  class="flex items-center gap-1"
                >
                  <Label for="focused-gq-score" class="text-[12px] text-ink-muted">本题</Label>
                  <Input
                    id="focused-gq-score"
                    type="number"
                    min="0.5"
                    step="0.5"
                    placeholder="分值"
                    class="h-7 w-16 px-2 text-center font-mono text-[12px]"
                    :model-value="editor.activeGroupChild.value.score ?? ''"
                    @update:model-value="
                      (v) => {
                        if (editor.activeGroupChild.value) {
                          editor.activeGroupChild.value.score = parsePositiveScore(v)
                        }
                      }
                    "
                  />
                  <span class="text-[12px] text-ink-muted">分</span>
                </div>
              </div>

              <div class="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-7 w-7 px-0"
                  :disabled="
                    editor.activeItem.value.questions.findIndex(
                      (q) => q.id === editor.activeGroupChild.value?.id,
                    ) <= 0
                  "
                  aria-label="上移题组小题"
                  @click="
                    editor.activeItem.value?.kind === 'group' &&
                    editor.activeGroupChild.value &&
                    editor.moveGroupChild(
                      editor.activeItem.value,
                      editor.activeItem.value.questions.findIndex(
                        (q) => q.id === editor.activeGroupChild.value?.id,
                      ),
                      -1,
                    )
                  "
                >
                  <ArrowUp class="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-7 w-7 px-0"
                  :disabled="
                    editor.activeItem.value.questions.findIndex(
                      (q) => q.id === editor.activeGroupChild.value?.id,
                    ) >=
                    editor.activeItem.value.questions.length - 1
                  "
                  aria-label="下移题组小题"
                  @click="
                    editor.activeItem.value?.kind === 'group' &&
                    editor.activeGroupChild.value &&
                    editor.moveGroupChild(
                      editor.activeItem.value,
                      editor.activeItem.value.questions.findIndex(
                        (q) => q.id === editor.activeGroupChild.value?.id,
                      ),
                      1,
                    )
                  "
                >
                  <ArrowDown class="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-7 w-7 px-0 text-danger hover:text-danger"
                  aria-label="删除题组小题"
                  @click="
                    editor.activeItem.value?.kind === 'group' &&
                    editor.activeGroupChild.value &&
                    editor.removeGroupChild(
                      editor.activeItem.value,
                      editor.activeItem.value.questions.findIndex(
                        (q) => q.id === editor.activeGroupChild.value?.id,
                      ),
                    )
                  "
                >
                  <Trash2 class="size-3.5" />
                </Button>
              </div>
            </div>

            <!-- Child Stem -->
            <div class="space-y-1.5">
              <Label for="focused-gq-stem" class="text-[12px]">小题题干</Label>
              <ExamRichEditor
                id="focused-gq-stem"
                ref="groupChildStemRef"
                v-model="editor.activeGroupChild.value.stem"
                :invalid="!hasRichContent(editor.activeGroupChild.value.stem)"
                min-height-class="min-h-16"
                placeholder="输入或粘贴题组小题题干…"
              />

              <div
                v-if="groupChildEmbeddedOptions"
                class="flex flex-wrap items-center justify-between gap-2 rounded-control border border-accent/40 bg-surface px-3 py-1.5 text-[12px]"
              >
                <span>检测到 {{ groupChildEmbeddedOptions.options.length }} 个选项</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  class="min-h-6 px-2 text-[11px]"
                  @click="
                    editor.activeGroupChild.value &&
                    applySplitOptions(editor.activeGroupChild.value, groupChildEmbeddedOptions)
                  "
                >
                  拆分到选项栏
                </Button>
              </div>
            </div>

            <!-- Child Options -->
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-[12px] text-ink-muted">选项（选填）</span>
                <div class="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="min-h-7 px-2 text-[12px]"
                    @click="
                      editor.activeGroupChild.value &&
                      editor.addPresetOptions(editor.activeGroupChild.value)
                    "
                  >
                    <Plus class="size-3.5" />
                    {{
                      editor.activeGroupChild.value.options.length === 0
                        ? '添加 A/B/C/D 选项'
                        : '添加选项'
                    }}
                  </Button>
                </div>
              </div>

              <div v-if="editor.activeGroupChild.value.options.length > 0" class="space-y-1.5">
                <div
                  v-for="(opt, optIdx) in editor.activeGroupChild.value.options"
                  :key="optIdx"
                  class="flex items-center gap-1.5"
                >
                  <Input
                    v-model="opt.label"
                    class="h-8 w-11 shrink-0 bg-surface px-1.5 text-center font-mono text-[12px]"
                  />
                  <ExamRichEditor
                    v-model="opt.text"
                    mode="inline"
                    class="min-w-0 flex-1"
                    :placeholder="`选项 ${opt.label}`"
                    @enter="
                      editor.activeGroupChild.value &&
                      onOptionEnterKey(editor.activeGroupChild.value, optIdx)
                    "
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="min-h-7 w-7 shrink-0 px-0 text-ink-muted hover:text-danger"
                    @click="
                      editor.activeGroupChild.value &&
                      editor.removeOptionAt(editor.activeGroupChild.value, optIdx)
                    "
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            <!-- Child Answer & Analysis -->
            <div v-if="editor.advancedFields.value.answer" class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <Label for="focused-gq-ans" class="text-[12px]">【答案】（选填）</Label>
                <div
                  v-if="editor.activeGroupChild.value.options.length > 0"
                  class="flex flex-wrap items-center gap-1"
                >
                  <button
                    v-for="opt in editor.activeGroupChild.value.options"
                    :key="opt.label"
                    type="button"
                    class="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border px-1.5 font-mono text-[11px] font-medium transition-colors"
                    :class="
                      isOptionAnswerSelected(editor.activeGroupChild.value.answer, opt.label)
                        ? 'border-ink bg-ink text-surface'
                        : 'border-line bg-surface text-ink hover:border-ink/40'
                    "
                    @click="
                      editor.activeGroupChild.value &&
                      (editor.activeGroupChild.value.answer = editor.toggleChoiceAnswer(
                        editor.activeGroupChild.value.answer,
                        opt.label,
                        isMultiChoiceSection,
                      ))
                    "
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
              <ExamRichEditor
                id="focused-gq-ans"
                v-model="editor.activeGroupChild.value.answer"
                min-height-class="min-h-11"
                placeholder="留空则不输出【答案】"
              />
            </div>

            <div v-if="editor.advancedFields.value.analysis" class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <Label for="focused-gq-ana" class="text-[12px]">【解析】（选填）</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="min-h-7 px-2 text-[12px]"
                  @click="
                    editor.activeGroupChild.value &&
                    editor.addStep(editor.activeGroupChild.value.steps)
                  "
                >
                  <ListPlus class="size-3.5" />
                  添加步骤
                </Button>
              </div>
              <ExamRichEditor
                id="focused-gq-ana"
                v-model="editor.activeGroupChild.value.analysis"
                min-height-class="min-h-14"
                placeholder="留空则不输出【解析】"
              />

              <div v-if="editor.activeGroupChild.value.steps.length > 0" class="space-y-1.5 pt-1">
                <div
                  v-for="(_step, stepIdx) in editor.activeGroupChild.value.steps"
                  :key="stepIdx"
                  class="flex items-start gap-2"
                >
                  <Badge variant="outline" class="mt-2 shrink-0 font-mono text-[11px]">
                    步骤{{ stepIdx + 1 }}
                  </Badge>
                  <ExamRichEditor
                    :model-value="editor.activeGroupChild.value.steps[stepIdx] ?? ''"
                    mode="inline"
                    class="min-w-0 flex-1"
                    :placeholder="`输入【步骤${stepIdx + 1}】内容…`"
                    @update:model-value="
                      (v) => {
                        if (editor.activeGroupChild.value) {
                          editor.activeGroupChild.value.steps[stepIdx] = v
                        }
                      }
                    "
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="mt-1 min-h-7 w-7 shrink-0 px-0 text-ink-muted hover:text-danger"
                    @click="
                      editor.activeGroupChild.value &&
                      editor.removeStepAt(editor.activeGroupChild.value.steps, stepIdx)
                    "
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Zone 3: Pinned Bottom Rapid-Entry Bar -->
    <div
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-3.5 py-2.5"
    >
      <div class="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px]"
          :disabled="!editor.canGoPrev.value"
          @click="editor.goPrev()"
        >
          <ArrowLeft class="size-4" />
          上一题
        </Button>
        <span class="min-w-16 text-center font-mono text-[13px] text-ink-muted tabular-nums">
          {{ editor.activeNavIndex.value >= 0 ? editor.activeNavIndex.value + 1 : 0 }} /
          {{ editor.flatNavEntries.value.length }}
        </span>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px]"
          :disabled="!editor.canGoNext.value"
          @click="editor.goNext()"
        >
          下一题
          <ArrowRight class="size-4" />
        </Button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button type="button" variant="secondary" size="sm" class="min-h-9 px-3 text-[13px]">
              <span>换下一个大题</span>
              <ChevronDown class="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-52">
            <DropdownMenuItem
              v-for="preset in SECTION_PRESETS"
              :key="preset.id"
              class="py-2 text-[13px]"
              @select="handleSwitchNextSection(preset)"
            >
              <Plus class="size-3.5 text-ink-muted" />
              <span>{{ preset.label }}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          variant="primary"
          size="sm"
          class="min-h-9 px-4 text-[13px] font-medium"
          title="快捷键：Ctrl + Enter"
          @click="editor.addNextQuestion()"
        >
          <Plus class="size-4" />
          写下一题
        </Button>
      </div>
    </div>

    <!-- Delete Item Confirmation Dialog -->
    <AlertDialog
      :open="pendingDeleteItem !== null"
      @update:open="(val) => !val && (pendingDeleteItem = null)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确定删除这道题目吗？</AlertDialogTitle>
          <AlertDialogDescription>
            将删除“{{ pendingDeleteItem?.label }}”。如果误删，可随时点击顶部“撤销”按钮恢复。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction @click="confirmRemoveActiveItem">确定删除</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
</template>

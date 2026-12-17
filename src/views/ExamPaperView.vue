<script setup lang="ts">
import { computed, onMounted, provide, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Info,
  ListTree,
  Monitor,
  Moon,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from 'lucide-vue-next'

import ExamFocusedEditor from '@/components/exam-paper/ExamFocusedEditor.vue'
import ExamImportDialog from '@/components/exam-paper/ExamImportDialog.vue'
import ExamOutlineSidebar from '@/components/exam-paper/ExamOutlineSidebar.vue'
import ExamPaperPreview from '@/components/exam-paper/ExamPaperPreview.vue'
import ExamPasteQuestionsDialog from '@/components/exam-paper/ExamPasteQuestionsDialog.vue'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ThemeSwitcher } from '@/components/ui/theme-switcher'
import { useToast } from '@/components/ui/toast'
import {
  createExamPaperEditor,
  examPaperContextKey,
  type AdvancedFieldKey,
} from '@/composables/useExamPaperEditor'
import { useTheme } from '@/composables/useTheme'
import { downloadDocxFile, sanitizeFilename } from '@/lib/exam-paper/docxBuilder'
import { serializeExamJson } from '@/lib/exam-paper/parser'
import {
  computePaperStats,
  formatScore,
  prepareExamDocumentForExport,
  type ValidationIssue,
} from '@/lib/exam-paper/render'
import type { ExamDocument } from '@/lib/exam-paper/types'

function tryUseToast() {
  try {
    return useToast()
  } catch {
    return null
  }
}

function tryUseTheme(): boolean {
  try {
    useTheme()
    return true
  } catch {
    return false
  }
}

const toastApi = tryUseToast()
const hasThemeProvider = tryUseTheme()
const themeLabels = {
  system: '跟随系统',
  light: '浅色模式',
  dark: '深色模式',
} as const
const editor = createExamPaperEditor()
provide(examPaperContextKey, editor)

const mobileTab = ref<'edit' | 'preview'>('edit')
const outlineSheetOpen = ref(false)
const importDialogOpen = ref(false)
const pasteDialogOpen = ref(false)
const specDialogOpen = ref(false)
const advancedDialogOpen = ref(false)
const exportDialogOpen = ref(false)
const showPreview = ref(true)
const exporting = ref(false)

const isDefaultOrEmptyTitle = computed(() => {
  const trimmed = editor.doc.value.title.trim()
  return trimmed.length === 0 || trimmed === '未命名试卷'
})

function focusExamTitleInput() {
  const inputEl = document.getElementById('exam-title') as HTMLInputElement | null
  if (!inputEl) return
  inputEl.focus()
  inputEl.select()
}

type ExportVariant = 'student' | 'teacher' | 'both'
const exportVariant = ref<ExportVariant>('student')
const skipEmptyOnExport = ref(true)

const pendingPresetConfirm = ref<'sample' | 'empty' | null>(null)

const ADVANCED_FIELD_ITEMS: Array<{
  key: AdvancedFieldKey
  id: string
  label: string
  description: string
}> = [
  {
    key: 'answer',
    id: 'advanced-field-answer',
    label: '参考答案',
    description: '在每道题下方显示【答案】输入框',
  },
  {
    key: 'analysis',
    id: 'advanced-field-analysis',
    label: '题目解析与评分步骤',
    description: '在每道题下方显示【解析】与【步骤】输入框',
  },
  {
    key: 'difficulty',
    id: 'advanced-field-difficulty',
    label: '难度标记',
    description: '为题目选择“容易”到“困难”五档难度',
  },
  {
    key: 'knowledge',
    id: 'advanced-field-knowledge',
    label: '知识点标签',
    description: '标注考查知识点，支持同卷复用',
  },
]

const formattedSavedTime = computed(() => {
  const dt = editor.lastSavedAt.value
  if (!dt) return ''
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
})

const scoreSummary = computed(() => {
  const total = editor.stats.value.totalScore
  const rounded = Math.round(total * 100) / 100
  if (rounded === 100) {
    return {
      text: '总分 100 分',
      hint: '已满 100 分',
      tone: 'accent' as const,
    }
  }
  if (rounded === 0) {
    return {
      text: '总分 0 分',
      hint: '暂未设置分值',
      tone: 'outline' as const,
    }
  }
  if (rounded < 100) {
    const diff = Math.round((100 - rounded) * 100) / 100
    return {
      text: `总分 ${formatScore(rounded)} 分`,
      hint: `距 100 分差 ${formatScore(diff)} 分`,
      tone: 'outline' as const,
    }
  }
  const over = Math.round((rounded - 100) * 100) / 100
  return {
    text: `总分 ${formatScore(rounded)} 分`,
    hint: `超出 100 分 ${formatScore(over)} 分`,
    tone: 'accent-alt' as const,
  }
})

const exportPreviewStats = computed(() => {
  const prepared = prepareExamDocumentForExport(editor.doc.value, {
    includeAnswers: exportVariant.value !== 'student',
    skipEmptyQuestions: skipEmptyOnExport.value,
  })
  return computePaperStats(prepared)
})

const canDownloadWithCurrentOptions = computed(() => {
  if (editor.errorIssues.value.length === 0) return true
  return skipEmptyOnExport.value && exportPreviewStats.value.questionCount > 0
})

onMounted(() => {
  document.title = '试卷制作 · Tools'
})

function notify(
  title: string,
  description?: string,
  variant: 'default' | 'success' | 'danger' = 'default',
) {
  toastApi?.toast({ title, description, variant })
}

function handleUndo() {
  if (editor.undo()) {
    notify('已撤销上一步操作')
  }
}

function requestLoadPreset(kind: 'sample' | 'empty') {
  pendingPresetConfirm.value = kind
}

function confirmLoadPreset() {
  const kind = pendingPresetConfirm.value
  pendingPresetConfirm.value = null
  if (!kind) return
  applyPreset(kind)
}

function applyPreset(kind: 'sample' | 'empty') {
  editor.loadPresetDocument(kind)
  if (kind === 'sample') {
    notify('已载入示例试卷', '您可以对照了解排版效果，随时可点击“更多 → 新建空白试卷”重新开始。', 'success')
  } else {
    notify('已新建空白试卷', '从第 1 题开始，一题接一题填写即可。', 'success')
  }
}

function handleImportApply(imported: ExamDocument, mode: 'replace' | 'append') {
  editor.applyImport(imported, mode)
  if (mode === 'replace') {
    notify('已导入并替换试卷', `共导入 ${imported.sections.length} 个大题。`, 'success')
  } else {
    notify('已追加大题', `向当前试卷追加了 ${imported.sections.length} 个大题。`, 'success')
  }
}

function handleQuestionsAppended(payload: {
  questionCount: number
  sectionCount: number
  targetLabel: string
}) {
  if (payload.sectionCount > 0) {
    notify(
      `已追加 ${payload.questionCount} 道题`,
      `共追加 ${payload.sectionCount} 个大题至${payload.targetLabel}，可随时点击“撤销”恢复。`,
      'success',
    )
  } else {
    notify(
      `已追加 ${payload.questionCount} 道题`,
      `已追加到「${payload.targetLabel}」末尾，可随时点击“撤销”恢复。`,
      'success',
    )
  }
}

function openExportDialog() {
  exportVariant.value = editor.hasAnyAnswerOrAnalysis.value ? 'both' : 'student'
  skipEmptyOnExport.value = editor.errorIssues.value.length > 0
  exportDialogOpen.value = true
}

function handleConfirmExportDocx() {
  if (exporting.value) return
  if (!canDownloadWithCurrentOptions.value) {
    notify('当前没有可导出的有效题目', '请先填写至少一道题目的题干内容。', 'danger')
    return
  }

  exporting.value = true
  try {
    const skipEmpty = editor.errorIssues.value.length > 0 && skipEmptyOnExport.value
    if (exportVariant.value === 'both') {
      const studentFile = downloadDocxFile(editor.doc.value, {
        includeAnswers: false,
        skipEmptyQuestions: skipEmpty,
        filenameSuffix: '_试卷',
      })
      const teacherFile = downloadDocxFile(editor.doc.value, {
        includeAnswers: true,
        skipEmptyQuestions: skipEmpty,
        filenameSuffix: '_参考答案',
      })
      notify('已下载两份 Word 文档', `学生卷：${studentFile}；答案卷：${teacherFile}`, 'success')
    } else if (exportVariant.value === 'teacher') {
      const filename = downloadDocxFile(editor.doc.value, {
        includeAnswers: true,
        skipEmptyQuestions: skipEmpty,
      })
      notify('Word 试卷已下载', `文件名：${filename}，可在浏览器下载记录中打开。`, 'success')
    } else {
      const filename = downloadDocxFile(editor.doc.value, {
        includeAnswers: false,
        skipEmptyQuestions: skipEmpty,
      })
      notify('Word 试卷已下载', `文件名：${filename}，可在浏览器下载记录中打开。`, 'success')
    }
    exportDialogOpen.value = false
  } catch (err) {
    notify('下载失败', err instanceof Error ? err.message : '生成 Word 文档时发生错误。', 'danger')
  } finally {
    exporting.value = false
  }
}

function handleExportJson() {
  const json = serializeExamJson(editor.doc.value)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${sanitizeFilename(editor.doc.value.title)}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  notify('已保存试卷备份文件', '下次可通过“导入旧卷 → 备份恢复”继续编辑。')
}

function handleIssueClick(issue: ValidationIssue) {
  editor.jumpToIssue(issue)
  exportDialogOpen.value = false
  mobileTab.value = 'edit'
}

function handlePreviewSelect(payload: {
  target?: 'title'
  sectionId?: string
  itemId?: string
  childId?: string
}) {
  if (payload.target === 'title') {
    mobileTab.value = 'edit'
    focusExamTitleInput()
    return
  }
  if (payload.sectionId && payload.itemId) {
    editor.selectItem(payload.sectionId, payload.itemId, payload.childId)
  } else if (payload.sectionId) {
    editor.selectSection(payload.sectionId)
  }
}
</script>

<template>
  <div
    class="flex min-h-[100dvh] w-full flex-col bg-surface text-ink lg:h-[100dvh] lg:overflow-hidden"
  >
    <!-- Top Workspace Bar -->
    <header
      class="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-line bg-raised px-3 py-2.5 sm:px-4"
    >
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
        <RouterLink
          to="/"
          aria-label="返回工具集首页"
          title="返回首页"
          class="inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-ink-muted transition-colors hover:bg-control hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid"
        >
          <ArrowLeft class="size-4" />
        </RouterLink>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px] lg:hidden"
          aria-label="打开试卷目录"
          @click="outlineSheetOpen = true"
        >
          <ListTree class="size-4" />
          目录
        </Button>

        <div
          class="flex min-w-56 flex-1 items-center gap-1.5 rounded-control border border-line bg-surface pl-2.5 pr-1 py-0.5 sm:max-w-md lg:max-w-lg"
          :class="!editor.doc.value.title.trim() && 'border-danger'"
        >
          <label
            for="exam-title"
            class="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[12px] font-medium text-ink-muted select-none"
            title="此标题将显示在 Word 试卷顶部并作为默认文件名"
          >
            <Pencil class="size-3.5 text-ink-faint" aria-hidden="true" />
            <span>试卷标题</span>
          </label>
          <span class="h-4 w-px shrink-0 bg-line" aria-hidden="true" />
          <Input
            id="exam-title"
            :model-value="editor.doc.value.title"
            :invalid="!editor.doc.value.title.trim()"
            class="h-8 min-w-0 flex-1 border-0 bg-transparent px-1.5 text-[14px] font-semibold shadow-none focus-visible:ring-0"
            placeholder="请输入试卷标题，例如：2026年春季期末考试卷"
            aria-label="试卷标题"
            @update:model-value="(v) => editor.setTitle(String(v))"
          />
          <button
            v-if="isDefaultOrEmptyTitle"
            type="button"
            class="shrink-0 rounded-[6px] bg-control px-1.5 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:text-ink"
            title="点击立即修改试卷标题"
            @click="focusExamTitleInput"
          >
            {{ editor.doc.value.title.trim() ? '待命名' : '必填' }}
          </button>
        </div>

        <!-- Score & Question Count Summary -->
        <div class="hidden items-center gap-1.5 text-[13px] md:flex">
          <Badge variant="outline" class="h-7 px-2.5 font-mono text-[12px] tabular-nums">
            共 {{ editor.stats.value.questionCount }} 题
          </Badge>
          <Badge
            :variant="scoreSummary.tone"
            class="h-7 px-2.5 text-[12px] tabular-nums"
            :title="scoreSummary.hint"
          >
            <Check v-if="scoreSummary.tone === 'accent'" class="mr-1 size-3.5" />
            <span>{{ scoreSummary.text }}</span>
            <span
              v-if="scoreSummary.tone !== 'accent' && editor.stats.value.totalScore > 0"
              class="ml-1 text-[11px] opacity-80"
            >
              ({{ scoreSummary.hint }})
            </span>
          </Badge>
        </div>

        <!-- Auto-save Status -->
        <span
          v-if="formattedSavedTime"
          class="hidden items-center gap-1 text-[12px] text-ink-muted xl:inline-flex"
          title="您的修改已自动保存在当前浏览器中，关闭页面也不会丢失"
        >
          <CheckCircle2 class="size-3.5 text-accent" />
          已自动保存 {{ formattedSavedTime }}
        </span>
      </div>

      <div class="flex shrink-0 flex-wrap items-center gap-2">
        <Tabs
          :model-value="mobileTab"
          class="xl:hidden"
          @update:model-value="
            (v) => {
              if (v === 'edit' || v === 'preview') mobileTab = v
            }
          "
        >
          <TabsList>
            <TabsTrigger value="edit">编辑</TabsTrigger>
            <TabsTrigger value="preview">预览</TabsTrigger>
          </TabsList>
        </Tabs>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-9 px-2.5 text-[13px]"
          :disabled="!editor.canUndo.value"
          @click="handleUndo"
        >
          <Undo2 class="size-4" />
          <span class="hidden sm:inline">撤销</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px]"
          @click="pasteDialogOpen = true"
        >
          <ClipboardPaste class="size-4" />
          粘贴识题
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px]"
          @click="importDialogOpen = true"
        >
          <Upload class="size-4" />
          导入旧卷
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              class="min-h-9 px-2.5 text-[13px]"
              aria-label="更多操作"
            >
              <MoreHorizontal class="size-4" />
              <span class="hidden sm:inline">更多</span>
              <Badge
                v-if="editor.enabledAdvancedFieldCount.value > 0"
                variant="accent"
                class="h-4.5 px-1.5 font-mono text-[11px] tabular-nums"
              >
                {{ editor.enabledAdvancedFieldCount.value }}
              </Badge>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-56">
            <DropdownMenuLabel>按需功能</DropdownMenuLabel>
            <DropdownMenuItem @select="advancedDialogOpen = true">
              <SlidersHorizontal class="size-4 text-ink-muted" />
              <span>录入答案与解析设置</span>
            </DropdownMenuItem>
            <DropdownMenuItem class="hidden xl:flex" @select="showPreview = !showPreview">
              <EyeOff v-if="showPreview" class="size-4 text-ink-muted" />
              <Eye v-else class="size-4 text-ink-muted" />
              <span>{{ showPreview ? '隐藏右侧预览' : '显示右侧预览' }}</span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuLabel>试卷管理</DropdownMenuLabel>
            <DropdownMenuItem @select="requestLoadPreset('empty')">
              <RotateCcw class="size-4 text-ink-muted" />
              <span>新建空白试卷</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="requestLoadPreset('sample')">
              <Sparkles class="size-4 text-ink-muted" />
              <span>查看示例试卷</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="handleExportJson">
              <FileCode2 class="size-4 text-ink-muted" />
              <span>保存试卷备份文件</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="specDialogOpen = true">
              <Info class="size-4 text-ink-muted" />
              <span>排版格式说明</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <ThemeSwitcher v-if="hasThemeProvider" label="切换外观主题" :labels="themeLabels">
          <template #icon="{ theme }">
            <Sun v-if="theme === 'light'" class="size-4" aria-hidden="true" />
            <Moon v-else-if="theme === 'dark'" class="size-4" aria-hidden="true" />
            <Monitor v-else class="size-4" aria-hidden="true" />
          </template>
        </ThemeSwitcher>

        <Button
          type="button"
          variant="primary"
          size="sm"
          class="min-h-9 px-3.5 text-[13px] font-medium"
          :loading="exporting"
          @click="openExportDialog"
        >
          <Download class="size-4" />
          下载 Word 试卷
        </Button>
      </div>
    </header>

    <!-- 3-Zone Responsive Authoring Workbench -->
    <div
      class="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[17.5rem_minmax(0,1fr)]"
      :class="
        showPreview
          ? 'xl:grid-cols-[17.5rem_minmax(0,1.2fr)_minmax(24rem,0.9fr)] 2xl:grid-cols-[19rem_minmax(0,1.25fr)_minmax(28rem,0.95fr)]'
          : 'xl:grid-cols-[18.5rem_minmax(0,1fr)]'
      "
    >
      <!-- Zone 1: Desktop Outline Sidebar -->
      <div class="hidden min-h-0 flex-col lg:flex">
        <ExamOutlineSidebar />
      </div>

      <!-- Zone 2: Focused Single-Item Editor -->
      <div
        class="min-h-0 min-w-0 flex-col"
        :class="mobileTab === 'edit' ? 'flex' : 'hidden xl:flex'"
      >
        <ExamFocusedEditor @open-paste="pasteDialogOpen = true" />
      </div>

      <!-- Zone 3: Bidirectional Live Preview -->
      <div
        class="min-h-0 min-w-0 flex-col"
        :class="[
          mobileTab === 'preview' ? 'flex' : 'hidden',
          showPreview ? 'xl:flex' : 'xl:hidden',
        ]"
      >
        <ExamPaperPreview
          :doc="editor.doc.value"
          :error-count="editor.errorIssues.value.length"
          :warning-count="editor.warningIssues.value.length"
          :active-section-id="editor.activeSection.value?.id"
          :active-item-id="editor.activeItem.value?.id ?? null"
          :active-child-id="editor.activeGroupChild.value?.id ?? null"
          @select="handlePreviewSelect"
        />
      </div>
    </div>

    <!-- Mobile Outline Drawer -->
    <Sheet v-model:open="outlineSheetOpen">
      <SheetContent side="left" class="flex w-[min(22rem,90vw)] flex-col gap-3 p-4">
        <SheetHeader>
          <SheetTitle>试卷目录</SheetTitle>
          <SheetDescription>点击大题或题目，快速切换编辑位置</SheetDescription>
        </SheetHeader>
        <ExamOutlineSidebar @item-selected="outlineSheetOpen = false" />
      </SheetContent>
    </Sheet>

    <!-- Import Dialog -->
    <ExamImportDialog v-model:open="importDialogOpen" @apply="handleImportApply" />

    <!-- Paste Questions Recognition Dialog -->
    <ExamPasteQuestionsDialog
      v-model:open="pasteDialogOpen"
      @appended="handleQuestionsAppended"
    />

    <!-- Smart Export Word Dialog -->
    <Dialog v-model:open="exportDialogOpen">
      <DialogContent class="w-[min(36rem,calc(100vw-2rem))] space-y-4">
        <div class="space-y-1 pr-6">
          <DialogTitle>下载 Word 试卷（.docx）</DialogTitle>
          <DialogDescription>
            自动排版为 A4 标准宋体格式，下载后可直接用 Word 或 WPS 打开打印。
          </DialogDescription>
        </div>

        <!-- Issues Section if any -->
        <Alert v-if="editor.errorIssues.value.length > 0" variant="danger" class="bg-surface">
          <AlertTitle>还有 {{ editor.errorIssues.value.length }} 处未填写完成</AlertTitle>
          <AlertDescription class="mt-2 space-y-2">
            <ul class="max-h-36 space-y-1 overflow-y-auto text-[13px]">
              <li
                v-for="(issue, idx) in editor.errorIssues.value.slice(0, 6)"
                :key="`${issue.code}-${idx}`"
                class="flex items-center justify-between gap-2 rounded-[6px] bg-raised px-2.5 py-1.5"
              >
                <span class="min-w-0 flex-1 text-ink">{{ issue.message }}</span>
                <Button
                  v-if="issue.sectionId"
                  type="button"
                  variant="secondary"
                  size="sm"
                  class="min-h-7 shrink-0 px-2.5 text-[12px]"
                  @click="handleIssueClick(issue)"
                >
                  去填写
                </Button>
              </li>
            </ul>
            <p
              v-if="editor.errorIssues.value.length > 6"
              class="text-[12px] text-ink-muted"
            >
              另有 {{ editor.errorIssues.value.length - 6 }} 处未填项…
            </p>
            <div
              class="flex items-center justify-between gap-3 rounded-control border border-line bg-raised px-3 py-2"
            >
              <label for="skip-empty-switch" class="cursor-pointer text-[13px] text-ink">
                <span class="font-medium">自动跳过空白题目并继续下载</span>
                <span class="block text-[12px] text-ink-muted">
                  开启后将只导出已填写题干的 {{ exportPreviewStats.questionCount }} 道题目
                </span>
              </label>
              <Switch
                id="skip-empty-switch"
                :model-value="skipEmptyOnExport"
                @update:model-value="(val) => (skipEmptyOnExport = Boolean(val))"
              />
            </div>
          </AlertDescription>
        </Alert>

        <!-- Paper Title Quick Check / Edit -->
        <div class="space-y-1.5">
          <label for="export-exam-title" class="block text-[13px] font-medium text-ink">
            试卷标题（显示在试卷顶部并作为文件名）
          </label>
          <Input
            id="export-exam-title"
            :model-value="editor.doc.value.title"
            :invalid="!editor.doc.value.title.trim()"
            class="h-9 text-[14px] font-medium"
            placeholder="请输入试卷标题，例如：2026年春季期末考试卷"
            @update:model-value="(v) => editor.setTitle(String(v))"
          />
        </div>

        <!-- Version Selection -->
        <div class="space-y-2">
          <p class="text-[13px] font-medium text-ink">选择下载内容</p>
          <div class="grid gap-2">
            <button
              type="button"
              class="flex items-start gap-3 rounded-control border px-3.5 py-3 text-left transition-colors"
              :class="
                exportVariant === 'student'
                  ? 'border-ink bg-control'
                  : 'border-line bg-surface hover:bg-control/50'
              "
              @click="exportVariant = 'student'"
            >
              <FileText class="mt-0.5 size-4 shrink-0 text-ink" />
              <div class="min-w-0 flex-1">
                <p class="text-[14px] font-medium text-ink">学生考试卷（不含答案与解析）</p>
                <p class="text-[12px] text-ink-muted">
                  只包含试卷标题、大题与题目内容，适合直接打印发给学生考试
                </p>
              </div>
            </button>

            <button
              v-if="editor.hasAnyAnswerOrAnalysis.value"
              type="button"
              class="flex items-start gap-3 rounded-control border px-3.5 py-3 text-left transition-colors"
              :class="
                exportVariant === 'teacher'
                  ? 'border-ink bg-control'
                  : 'border-line bg-surface hover:bg-control/50'
              "
              @click="exportVariant = 'teacher'"
            >
              <CheckCircle2 class="mt-0.5 size-4 shrink-0 text-accent" />
              <div class="min-w-0 flex-1">
                <p class="text-[14px] font-medium text-ink">教师参考卷（含已填的答案与解析）</p>
                <p class="text-[12px] text-ink-muted">
                  保留您录入的参考答案、解析与步骤，适合阅卷和教务处归档
                </p>
              </div>
            </button>

            <button
              v-if="editor.hasAnyAnswerOrAnalysis.value"
              type="button"
              class="flex items-start gap-3 rounded-control border px-3.5 py-3 text-left transition-colors"
              :class="
                exportVariant === 'both'
                  ? 'border-ink bg-control'
                  : 'border-line bg-surface hover:bg-control/50'
              "
              @click="exportVariant = 'both'"
            >
              <Download class="mt-0.5 size-4 shrink-0 text-accent" />
              <div class="min-w-0 flex-1">
                <p class="text-[14px] font-medium text-ink">同时下载两份（学生卷 + 参考答案卷）</p>
                <p class="text-[12px] text-ink-muted">
                  一次生成两份独立的 Word 文档，省去手动删答案的麻烦
                </p>
              </div>
            </button>
          </div>
        </div>

        <!-- Summary bar -->
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2 text-[12px] text-ink-muted"
        >
          <span class="truncate">
            文件名称：<strong class="text-ink">{{ sanitizeFilename(editor.doc.value.title) }}.docx</strong>
          </span>
          <span class="shrink-0 font-mono tabular-nums">
            {{ exportPreviewStats.sectionCount }} 大题 · {{ exportPreviewStats.questionCount }} 题 ·
            {{ formatScore(exportPreviewStats.totalScore) || '0' }} 分
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
          <DialogClose as-child>
            <Button type="button" variant="ghost" size="sm" class="min-h-9 px-3 text-[13px]">
              取消
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="primary"
            size="sm"
            class="min-h-9 px-4 text-[13px]"
            :disabled="!canDownloadWithCurrentOptions || exporting"
            :loading="exporting"
            @click="handleConfirmExportDocx"
          >
            <Download class="size-4" />
            立即下载 Word
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    <!-- Confirm Preset Replacement Dialog -->
    <AlertDialog
      :open="pendingPresetConfirm !== null"
      @update:open="(val) => !val && (pendingPresetConfirm = null)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {{ pendingPresetConfirm === 'empty' ? '确定新建空白试卷吗？' : '确定切换为示例试卷吗？' }}
          </AlertDialogTitle>
          <AlertDialogDescription>
            此操作会替换当前编辑中的试卷内容（如果不小心点错，之后仍可点击顶部“撤销”按钮恢复）。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>先不换</AlertDialogCancel>
          <AlertDialogAction @click="confirmLoadPreset">
            {{ pendingPresetConfirm === 'empty' ? '确定新建空白卷' : '确定查看示例' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <!-- Optional Answer & Taxonomy Fields Dialog -->
    <Dialog v-model:open="advancedDialogOpen">
      <DialogContent class="w-[min(32rem,calc(100vw-2rem))] space-y-4">
        <div class="space-y-1 pr-6">
          <DialogTitle>额外录入项（按需开启）</DialogTitle>
          <DialogDescription>
            默认只需录入题目本身。如需同时录入参考答案、解析或难度，打开对应开关即可；关闭不会删除已填内容。
          </DialogDescription>
        </div>
        <div class="space-y-2">
          <div
            v-for="item in ADVANCED_FIELD_ITEMS"
            :key="item.key"
            class="flex items-center justify-between gap-3 rounded-control border border-line bg-surface px-3.5 py-2.5"
          >
            <label :for="item.id" class="min-w-0 flex-1 cursor-pointer">
              <span class="block text-[14px] font-medium text-ink">{{ item.label }}</span>
              <span class="block text-[12px] text-ink-muted">{{ item.description }}</span>
            </label>
            <Switch
              :id="item.id"
              :model-value="editor.advancedFields.value[item.key]"
              @update:model-value="(val) => editor.setAdvancedField(item.key, Boolean(val))"
            />
          </div>
        </div>
        <div class="flex items-center justify-between pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="text-[12px] text-ink-muted"
            @click="
              editor.setAllAdvancedFields(
                editor.enabledAdvancedFieldCount.value < ADVANCED_FIELD_ITEMS.length,
              )
            "
          >
            {{
              editor.enabledAdvancedFieldCount.value < ADVANCED_FIELD_ITEMS.length
                ? '全部开启'
                : '全部关闭'
            }}
          </Button>
          <DialogClose as-child>
            <Button type="button" variant="primary" size="sm">完成</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>

    <!-- Template Spec Dialog -->
    <Dialog v-model:open="specDialogOpen">
      <DialogContent class="w-[min(34rem,calc(100vw-2rem))] space-y-3">
        <div class="space-y-1 pr-6">
          <DialogTitle>Word 排版格式说明</DialogTitle>
          <DialogDescription>
            系统会自动按标准大学试卷格式排版，无需您在 Word 中手动调字体和行距。
          </DialogDescription>
        </div>
        <ul class="list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-ink-muted">
          <li>
            页面与字体：A4 竖向，宋体（标题三号加粗居中、大题小四加粗、正文五号）+ Times New
            Roman，1.5 倍行距。
          </li>
          <li>
            自动连续题号：全卷小题从 1 起自动顺延，增删或调换顺序时题号自动更新，不会错号。
          </li>
          <li>
            含多问大题（如第(1)(2)问）：整题占 1 个题号，下方自动生成（1）（2）小问编号。
          </li>
          <li>
            材料/案例题：一段共享材料下可挂多道小题，支持以（一）/ 第一节 / A 分隔。
          </li>
          <li>空白自动省略：未填写的选项、答案、解析等内容导出时会自动隐藏，不留空行。</li>
        </ul>
        <div class="flex justify-end pt-1">
          <DialogClose as-child>
            <Button type="button" variant="primary" size="sm">知道了</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>

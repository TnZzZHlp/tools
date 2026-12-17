<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, ClipboardCopy, FileUp, Sparkles, Upload } from 'lucide-vue-next'

import ExamRichEditor from './ExamRichEditor.vue'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  buildAiPromptTemplate,
  parseExamDocx,
  parseExamJson,
  parseExamPdf,
  parseExamQuestions,
  parseExamRichHtml,
  parseExamText,
} from '@/lib/exam-paper/parser'
import { computePaperStats } from '@/lib/exam-paper/render'
import { hasRichContent, isRichTextHtml } from '@/lib/exam-paper/richText'
import type { ExamDocument } from '@/lib/exam-paper/types'

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  apply: [doc: ExamDocument, mode: 'replace' | 'append']
}>()

const activeTab = ref<'file' | 'text' | 'json'>('file')
const rawText = ref('')
const rawJson = ref('')

const fileName = ref('')
const fileLoading = ref(false)
const fileError = ref('')
const parsedFileDoc = ref<ExamDocument | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const promptCopied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const parsedTextResult = computed(() => {
  if (!hasRichContent(rawText.value)) return { doc: null, error: '' }
  try {
    const doc = isRichTextHtml(rawText.value)
      ? parseExamRichHtml(rawText.value)
      : parseExamText(rawText.value)
    if (doc.sections.length === 0) {
      const snippet = parseExamQuestions(rawText.value)
      if (snippet.sections.length > 0) {
        return {
          doc: {
            title: '粘贴识别题目',
            sections: snippet.sections,
          },
          error: '',
        }
      }
    }
    return { doc, error: '' }
  } catch (err) {
    return { doc: null, error: err instanceof Error ? err.message : '文本解析失败。' }
  }
})

const parsedJsonResult = computed(() => {
  if (!rawJson.value.trim()) return { doc: null, error: '' }
  try {
    const doc = parseExamJson(rawJson.value)
    return { doc, error: '' }
  } catch (err) {
    return { doc: null, error: err instanceof Error ? err.message : '数据格式解析失败。' }
  }
})

const activeDoc = computed<ExamDocument | null>(() => {
  if (activeTab.value === 'file') return parsedFileDoc.value
  if (activeTab.value === 'text') return parsedTextResult.value.doc
  return parsedJsonResult.value.doc
})

const activeStats = computed(() => (activeDoc.value ? computePaperStats(activeDoc.value) : null))

const activeError = computed(() => {
  if (activeTab.value === 'file') return fileError.value
  if (activeTab.value === 'text') return parsedTextResult.value.error
  return parsedJsonResult.value.error
})

watch(open, (isOpen) => {
  if (!isOpen) {
    fileError.value = ''
  }
})

async function handleFile(file: File) {
  fileError.value = ''
  parsedFileDoc.value = null
  fileName.value = file.name
  fileLoading.value = true

  try {
    const lower = file.name.toLowerCase()
    if (lower.endsWith('.pdf')) {
      const buffer = await file.arrayBuffer()
      parsedFileDoc.value = await parseExamPdf(buffer)
    } else if (lower.endsWith('.docx')) {
      const buffer = await file.arrayBuffer()
      parsedFileDoc.value = await parseExamDocx(buffer)
    } else if (lower.endsWith('.json')) {
      const text = await file.text()
      parsedFileDoc.value = parseExamJson(text)
    } else {
      const text = await file.text()
      parsedFileDoc.value = parseExamText(text)
    }
  } catch (err) {
    fileError.value = err instanceof Error ? err.message : '读取文件失败，请确认文件格式正确。'
  } finally {
    fileLoading.value = false
  }
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    void handleFile(file)
  }
  input.value = ''
}

function onDropFile(event: DragEvent) {
  const file = event.dataTransfer?.files?.[0]
  if (file) {
    void handleFile(file)
  }
}

async function copyAiPrompt() {
  try {
    await navigator.clipboard?.writeText(buildAiPromptTemplate())
    promptCopied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      promptCopied.value = false
    }, 1800)
  } catch {
    // Ignore clipboard rejection.
  }
}

function confirmApply(mode: 'replace' | 'append') {
  if (!activeDoc.value) return
  emit('apply', activeDoc.value, mode)
  open.value = false
}

onBeforeUnmount(() => clearTimeout(copyTimer))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[88dvh] w-[min(42rem,calc(100vw-2rem))] flex-col gap-4">
      <div class="space-y-1 pr-6">
        <DialogTitle>导入已有试卷</DialogTitle>
        <DialogDescription>
          直接上传手头的 Word（.docx）或 PDF 试卷，系统会自动拆分大题和题目，方便您直接修改。
        </DialogDescription>
      </div>

      <Tabs
        :model-value="activeTab"
        class="flex min-h-0 flex-1 flex-col gap-3"
        @update:model-value="
          (v) => {
            if (v === 'file' || v === 'text' || v === 'json') activeTab = v
          }
        "
      >
        <TabsList class="shrink-0 self-start">
          <TabsTrigger value="file">上传 Word / PDF</TabsTrigger>
          <TabsTrigger value="text">粘贴试卷文字</TabsTrigger>
          <TabsTrigger value="json">AI 整理 / 备份恢复</TabsTrigger>
        </TabsList>

        <TabsContent
          value="file"
          class="mt-0 flex min-h-0 flex-1 flex-col gap-3 data-[state=inactive]:hidden"
        >
          <input
            ref="fileInputRef"
            type="file"
            accept=".pdf,.docx,.txt,.md,.json"
            class="hidden"
            @change="onFileInputChange"
          />
          <button
            type="button"
            class="flex min-h-52 flex-col items-center justify-center gap-3 rounded-panel border-2 border-dashed border-line bg-surface px-6 py-8 text-center transition-colors hover:border-ink hover:bg-control"
            @click="fileInputRef?.click()"
            @dragover.prevent
            @drop.prevent="onDropFile"
          >
            <div
              class="flex size-12 items-center justify-center rounded-full border border-line bg-raised text-ink"
            >
              <Upload v-if="!fileLoading" class="size-5" />
              <FileUp v-else class="size-5 animate-pulse" />
            </div>
            <p class="text-[15px] font-medium text-ink">
              {{
                fileLoading
                  ? '正在识别试卷内容，请稍候…'
                  : fileName
                    ? `已选择文件：${fileName}`
                    : '点击选择电脑中的文件，或把文件拖到这里'
              }}
            </p>
            <p class="text-[13px] text-ink-muted">
              支持本工具导出的 Word（.docx）无损重新导入继续编辑，也支持外部 Word、PDF、纯文本或 JSON 备份文件，全部在本地处理
            </p>
          </button>
        </TabsContent>

        <TabsContent
          value="text"
          class="mt-0 flex min-h-0 flex-1 flex-col gap-2 data-[state=inactive]:hidden"
        >
          <div class="min-h-56 flex-1 overflow-y-auto">
            <ExamRichEditor
              v-model="rawText"
              :show-toolbar="false"
              min-height-class="min-h-56"
              placeholder="直接从 Word / WPS / 题库网页复制试卷粘贴到这里，自动保留波浪线、着重号、上下标、加粗、图片、表格等格式…"
            />
          </div>
          <p class="text-[12px] text-ink-muted">
            自动识别大题标题（如“一、选择题”）、题号（如“1.”）、A/B/C/D 选项以及小问（（1）），同时保留原有语义格式。
          </p>
        </TabsContent>

        <TabsContent
          value="json"
          class="mt-0 flex min-h-0 flex-1 flex-col gap-2.5 data-[state=inactive]:hidden"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[13px] text-ink-muted">
              可把凌乱的题目交给 AI（如 DeepSeek、Kimi、豆包等）按提示词整理后粘贴到下方：
            </span>
            <Button type="button" variant="secondary" size="sm" @click="copyAiPrompt">
              <Check v-if="promptCopied" class="size-3.5 text-accent" />
              <ClipboardCopy v-else class="size-3.5" />
              {{ promptCopied ? '已复制提示词' : '复制 AI 整理提示词' }}
            </Button>
          </div>
          <Textarea
            v-model="rawJson"
            :rows="9"
            class="min-h-52 flex-1 resize-y font-mono text-[13px] leading-6"
            placeholder='粘贴 AI 返回的整理结果，或之前导出的备份文件内容…'
            spellcheck="false"
          />
        </TabsContent>
      </Tabs>

      <Alert v-if="activeError" variant="danger" class="shrink-0 bg-surface">
        <AlertTitle>识别失败</AlertTitle>
        <AlertDescription>{{ activeError }}</AlertDescription>
      </Alert>

      <div
        v-else-if="activeDoc && activeStats"
        class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3.5 py-2.5 text-[13px]"
      >
        <span class="truncate font-medium text-ink">
          <Sparkles class="mr-1.5 inline size-4 text-accent" />
          已识别：{{ activeDoc.title }}
        </span>
        <div class="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{{ activeStats.sectionCount }} 个大题</Badge>
          <Badge variant="outline">{{ activeStats.questionCount }} 道题</Badge>
          <Badge v-if="activeStats.groupCount" variant="outline">
            {{ activeStats.groupCount }} 个材料题
          </Badge>
        </div>
      </div>

      <div class="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">
        <DialogClose as-child>
          <Button type="button" variant="ghost" size="sm" class="min-h-9 px-3 text-[13px]">
            取消
          </Button>
        </DialogClose>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          class="min-h-9 px-3 text-[13px]"
          :disabled="!activeDoc || activeStats?.sectionCount === 0"
          @click="confirmApply('append')"
        >
          追加到当前试卷末尾
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          class="min-h-9 px-4 text-[13px]"
          :disabled="!activeDoc || activeStats?.sectionCount === 0"
          @click="confirmApply('replace')"
        >
          替换当前试卷
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>

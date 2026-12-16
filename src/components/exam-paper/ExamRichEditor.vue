<script setup lang="ts">
import type { AnyExtension } from '@tiptap/core'
import { Bold as BoldExt } from '@tiptap/extension-bold'
import { Document } from '@tiptap/extension-document'
import { HardBreak } from '@tiptap/extension-hard-break'
import { Highlight } from '@tiptap/extension-highlight'
import { History } from '@tiptap/extension-history'
import { Image as ImageExt } from '@tiptap/extension-image'
import { Italic as ItalicExt } from '@tiptap/extension-italic'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Strike as StrikeExt } from '@tiptap/extension-strike'
import { Subscript as SubscriptExt } from '@tiptap/extension-subscript'
import { Superscript as SuperscriptExt } from '@tiptap/extension-superscript'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Text } from '@tiptap/extension-text'
import { TextAlign } from '@tiptap/extension-text-align'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import { Underline as UnderlineExt } from '@tiptap/extension-underline'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Highlighter,
  ImagePlus,
  IndentIncrease,
  Italic,
  Palette,
  Plus,
  Strikethrough,
  Subscript,
  Superscript,
  Table as TableIcon,
  Trash2,
  Underline,
  Waves,
} from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { examValueToEditorHtml, sanitizeExamHtml } from '@/lib/exam-paper/richText'
import { EmphasisDot, ParagraphIndent, WavyUnderline } from '@/lib/exam-paper/tiptapExtensions'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    modelValue: string
    id?: string
    mode?: 'block' | 'inline'
    placeholder?: string
    invalid?: boolean
    minHeightClass?: string
    showToolbar?: boolean
    ariaLabel?: string
  }>(),
  {
    id: undefined,
    mode: 'block',
    placeholder: '',
    invalid: false,
    minHeightClass: 'min-h-28',
    showToolbar: true,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  enter: []
  focus: []
  blur: []
}>()

const TEXT_COLORS = [
  { label: '红色', value: '#DC2626' },
  { label: '蓝色', value: '#2563EB' },
  { label: '绿色', value: '#16A34A' },
  { label: '橙色', value: '#EA580C' },
  { label: '紫色', value: '#9333EA' },
  { label: '灰色', value: '#6B7280' },
] as const

const HIGHLIGHT_COLORS = [
  { label: '黄色高亮', value: '#FEF08A' },
  { label: '绿色高亮', value: '#BBF7D0' },
  { label: '蓝色高亮', value: '#BFDBFE' },
  { label: '粉色高亮', value: '#FBCFE8' },
  { label: '橙色高亮', value: '#FED7AA' },
] as const

const isFocused = ref(false)
const colorPopoverOpen = ref(false)
const highlightPopoverOpen = ref(false)
const imageInputRef = ref<HTMLInputElement | null>(null)
const lastEmittedValue = ref<string>(props.modelValue)

const isInline = computed(() => props.mode === 'inline')

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('无法读取图片文件'))
      }
    }
    reader.onerror = () => reject(new Error('读取图片文件失败'))
    reader.readAsDataURL(file)
  })
}

async function insertImageFile(file: File) {
  if (!file.type.startsWith('image/')) return
  try {
    const dataUrl = await readFileAsDataUrl(file)
    editor.value?.chain().focus().setImage({ src: dataUrl, alt: file.name || '题目图片' }).run()
  } catch {
    // Ignore unreadable image file
  }
}

const extensions = computed<AnyExtension[]>(() => {
  const base: AnyExtension[] = [
    Document,
    Paragraph,
    Text,
    HardBreak,
    History,
    BoldExt,
    ItalicExt,
    UnderlineExt,
    WavyUnderline,
    EmphasisDot,
    StrikeExt,
    SuperscriptExt,
    SubscriptExt,
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
    ImageExt.configure({ inline: true, allowBase64: true }),
    Placeholder.configure({
      placeholder: props.placeholder,
    }),
  ]

  if (!isInline.value) {
    base.push(
      TextAlign.configure({ types: ['paragraph'] }),
      ParagraphIndent,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    )
  }

  return base
})

const editor = useEditor({
  content: examValueToEditorHtml(props.modelValue),
  extensions: extensions.value,
  editorProps: {
    attributes: {
      ...(props.id ? { id: props.id } : {}),
      ...(props.ariaLabel ? { 'aria-label': props.ariaLabel } : {}),
      class: cn(
        'exam-rich-content w-full focus:outline-none',
        isInline.value ? 'px-3 py-1.5 text-[14px] leading-6' : 'px-3 py-2.5 text-[15px] leading-relaxed',
        isInline.value ? 'min-h-9' : props.minHeightClass,
      ),
    },
    transformPastedHTML(html) {
      const cleaned = sanitizeExamHtml(html, {
        singleLine: isInline.value,
        preferPlainText: false,
      })
      return cleaned || html
    },
    handlePaste(_view, event) {
      const clipboard = event.clipboardData
      if (!clipboard) return false
      const html = clipboard.getData('text/html')
      const text = clipboard.getData('text/plain')
      // When pasting rich HTML into an empty block editor, use setContent so first-paragraph
      // block attributes (e.g. text-align: center, first-line indent) are preserved intact.
      if (html && !isInline.value && editor.value?.isEmpty) {
        const cleaned = sanitizeExamHtml(html, {
          singleLine: false,
          preferPlainText: false,
        })
        if (cleaned) {
          event.preventDefault()
          editor.value.commands.setContent(cleaned, { emitUpdate: true })
          return true
        }
      }
      // If clipboard has direct image file(s) and no rich HTML text, embed image as base64
      if (!html && !text.trim() && clipboard.items) {
        for (let i = 0; i < clipboard.items.length; i += 1) {
          const item = clipboard.items[i]
          if (item && item.kind === 'file' && item.type.startsWith('image/')) {
            const file = item.getAsFile()
            if (file) {
              event.preventDefault()
              void insertImageFile(file)
              return true
            }
          }
        }
      }
      return false
    },
    handleKeyDown(_view, event) {
      if (isInline.value && event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        emit('enter')
        return true
      }
      return false
    },
  },
  onUpdate({ editor: ed }) {
    const rawHtml = ed.getHTML()
    const normalized = sanitizeExamHtml(rawHtml, {
      singleLine: isInline.value,
      preferPlainText: true,
    })
    lastEmittedValue.value = normalized
    if (normalized !== props.modelValue) {
      emit('update:modelValue', normalized)
    }
  },
  onFocus() {
    isFocused.value = true
    emit('focus')
  },
  onBlur() {
    isFocused.value = false
    emit('blur')
  },
})

watch(
  () => props.modelValue,
  (nextValue) => {
    if (nextValue === lastEmittedValue.value) return
    lastEmittedValue.value = nextValue
    const ed = editor.value
    if (!ed) return
    const nextHtml = examValueToEditorHtml(nextValue)
    if (ed.getHTML() !== nextHtml) {
      ed.commands.setContent(nextHtml, { emitUpdate: false })
    }
  },
)

onBeforeUnmount(() => {
  editor.value?.destroy()
})

function onImageFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    void insertImageFile(file)
  }
  input.value = ''
}

function clearFormatting() {
  const ed = editor.value
  if (!ed) return
  ed.chain()
    .focus()
    .unsetAllMarks()
    .run()
  if (!isInline.value) {
    ed.chain().focus().setTextAlign('left').setParagraphIndent(0).run()
  }
}

function toggleWave() {
  const ed = editor.value
  if (!ed) return
  if (ed.isActive('wavyUnderline')) {
    ed.chain().focus().unsetWavyUnderline().run()
  } else {
    ed.chain().focus().unsetUnderline().setWavyUnderline().run()
  }
}

function toggleUnderlineSingle() {
  const ed = editor.value
  if (!ed) return
  if (ed.isActive('underline')) {
    ed.chain().focus().unsetUnderline().run()
  } else {
    ed.chain().focus().unsetWavyUnderline().setUnderline().run()
  }
}

function insertText(text: string) {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().insertContent(text).run()
}

function focus() {
  editor.value?.commands.focus('end')
}

defineExpose({
  focus,
  insertText,
  editor,
})

function btnClass(active: boolean): string {
  return cn(
    'inline-flex h-7 min-w-7 items-center justify-center rounded-[6px] px-1.5 text-[12px] transition-colors',
    active
      ? 'bg-ink text-surface'
      : 'text-ink-muted hover:bg-control hover:text-ink',
  )
}
</script>

<template>
  <div
    class="exam-rich-editor relative flex flex-col rounded-control border transition-colors"
    :class="[
      invalid ? 'border-danger' : isFocused ? 'border-ink/50' : 'border-line',
      isInline ? 'bg-raised' : 'bg-surface',
    ]"
  >
    <!-- Hidden local image picker -->
    <input
      ref="imageInputRef"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onImageFileChange"
    />

    <!-- Block mode toolbar -->
    <div
      v-if="showToolbar && !isInline && editor"
      class="flex flex-wrap items-center justify-between gap-1 border-b border-line bg-raised/70 px-2 py-1"
    >
      <div class="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="文本格式工具栏">
        <button
          type="button"
          title="加粗 (Ctrl+B)"
          aria-label="加粗"
          :class="btnClass(editor.isActive('bold'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleBold().run()"
        >
          <Bold class="size-3.5" />
        </button>
        <button
          type="button"
          title="斜体 (Ctrl+I)"
          aria-label="斜体"
          :class="btnClass(editor.isActive('italic'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleItalic().run()"
        >
          <Italic class="size-3.5" />
        </button>
        <button
          type="button"
          title="下划线 (Ctrl+U)"
          aria-label="下划线"
          :class="btnClass(editor.isActive('underline'))"
          @mousedown.prevent
          @click="toggleUnderlineSingle"
        >
          <Underline class="size-3.5" />
        </button>
        <button
          type="button"
          title="波浪线"
          aria-label="波浪线"
          :class="btnClass(editor.isActive('wavyUnderline'))"
          @mousedown.prevent
          @click="toggleWave"
        >
          <Waves class="size-3.5" />
        </button>
        <button
          type="button"
          title="着重号（字下加点）"
          aria-label="着重号"
          :class="btnClass(editor.isActive('emphasisDot'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleEmphasisDot().run()"
        >
          <span class="exam-emphasis-dot text-[12px] leading-none font-medium">点</span>
        </button>
        <button
          type="button"
          title="删除线"
          aria-label="删除线"
          :class="btnClass(editor.isActive('strike'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleStrike().run()"
        >
          <Strikethrough class="size-3.5" />
        </button>

        <span class="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

        <button
          type="button"
          title="上标"
          aria-label="上标"
          :class="btnClass(editor.isActive('superscript'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleSuperscript().run()"
        >
          <Superscript class="size-3.5" />
        </button>
        <button
          type="button"
          title="下标"
          aria-label="下标"
          :class="btnClass(editor.isActive('subscript'))"
          @mousedown.prevent
          @click="editor.chain().focus().toggleSubscript().run()"
        >
          <Subscript class="size-3.5" />
        </button>

        <span class="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

        <!-- Text Color -->
        <Popover v-model:open="colorPopoverOpen">
          <PopoverTrigger as-child>
            <button
              type="button"
              title="文字颜色"
              aria-label="文字颜色"
              :class="btnClass(Boolean(editor.getAttributes('textStyle').color))"
              @mousedown.prevent
            >
              <Palette class="size-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-auto p-2">
            <div class="flex items-center gap-1.5">
              <button
                v-for="c in TEXT_COLORS"
                :key="c.value"
                type="button"
                :title="c.label"
                class="size-5 rounded-full border border-line transition-transform hover:scale-110"
                :style="{ backgroundColor: c.value }"
                @mousedown.prevent
                @click="
                  editor.chain().focus().setColor(c.value).run();
                  colorPopoverOpen = false
                "
              />
              <button
                type="button"
                title="恢复默认颜色"
                class="ml-1 rounded-[6px] border border-line px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-control hover:text-ink"
                @mousedown.prevent
                @click="
                  editor.chain().focus().unsetColor().run();
                  colorPopoverOpen = false
                "
              >
                默认
              </button>
            </div>
          </PopoverContent>
        </Popover>

        <!-- Highlight -->
        <Popover v-model:open="highlightPopoverOpen">
          <PopoverTrigger as-child>
            <button
              type="button"
              title="荧光高亮"
              aria-label="荧光高亮"
              :class="btnClass(editor.isActive('highlight'))"
              @mousedown.prevent
            >
              <Highlighter class="size-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-auto p-2">
            <div class="flex items-center gap-1.5">
              <button
                v-for="h in HIGHLIGHT_COLORS"
                :key="h.value"
                type="button"
                :title="h.label"
                class="size-5 rounded-[4px] border border-line transition-transform hover:scale-110"
                :style="{ backgroundColor: h.value }"
                @mousedown.prevent
                @click="
                  editor.chain().focus().setHighlight({ color: h.value }).run();
                  highlightPopoverOpen = false
                "
              />
              <button
                type="button"
                title="取消高亮"
                class="ml-1 rounded-[6px] border border-line px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-control hover:text-ink"
                @mousedown.prevent
                @click="
                  editor.chain().focus().unsetHighlight().run();
                  highlightPopoverOpen = false
                "
              >
                无
              </button>
            </div>
          </PopoverContent>
        </Popover>

        <span class="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

        <!-- Alignment & Indent -->
        <button
          type="button"
          title="左对齐"
          aria-label="左对齐"
          :class="btnClass(editor.isActive({ textAlign: 'left' }))"
          @mousedown.prevent
          @click="editor.chain().focus().setTextAlign('left').run()"
        >
          <AlignLeft class="size-3.5" />
        </button>
        <button
          type="button"
          title="居中对齐（如古诗/标题）"
          aria-label="居中对齐"
          :class="btnClass(editor.isActive({ textAlign: 'center' }))"
          @mousedown.prevent
          @click="editor.chain().focus().setTextAlign('center').run()"
        >
          <AlignCenter class="size-3.5" />
        </button>
        <button
          type="button"
          title="右对齐（如落款）"
          aria-label="右对齐"
          :class="btnClass(editor.isActive({ textAlign: 'right' }))"
          @mousedown.prevent
          @click="editor.chain().focus().setTextAlign('right').run()"
        >
          <AlignRight class="size-3.5" />
        </button>
        <button
          type="button"
          title="两端对齐"
          aria-label="两端对齐"
          :class="btnClass(editor.isActive({ textAlign: 'justify' }))"
          @mousedown.prevent
          @click="editor.chain().focus().setTextAlign('justify').run()"
        >
          <AlignJustify class="size-3.5" />
        </button>
        <button
          type="button"
          title="首行缩进两字符"
          aria-label="首行缩进"
          :class="btnClass(Number(editor.getAttributes('paragraph').indent ?? 0) > 0)"
          @mousedown.prevent
          @click="editor.chain().focus().toggleParagraphIndent().run()"
        >
          <IndentIncrease class="size-3.5" />
        </button>

        <span class="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

        <!-- Image & Table -->
        <button
          type="button"
          title="插入图片（也可直接 Ctrl+V 粘贴截图）"
          aria-label="插入图片"
          :class="btnClass(false)"
          @mousedown.prevent
          @click="imageInputRef?.click()"
        >
          <ImagePlus class="size-3.5" />
        </button>
        <button
          type="button"
          title="插入 3×3 表格"
          aria-label="插入表格"
          :class="btnClass(editor.isActive('table'))"
          @mousedown.prevent
          @click="editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()"
        >
          <TableIcon class="size-3.5" />
        </button>

        <button
          type="button"
          title="清除格式"
          aria-label="清除格式"
          :class="btnClass(false)"
          @mousedown.prevent
          @click="clearFormatting"
        >
          <Eraser class="size-3.5" />
        </button>
      </div>

      <slot name="toolbar-right" />
    </div>

    <!-- Contextual Table controls when cursor is inside a table -->
    <div
      v-if="!isInline && editor?.isActive('table')"
      class="flex flex-wrap items-center gap-1 border-b border-line bg-control/60 px-2 py-1 text-[11px] text-ink-muted"
    >
      <span class="mr-1 font-medium text-ink">表格操作：</span>
      <button
        type="button"
        class="inline-flex items-center gap-0.5 rounded-[5px] border border-line bg-surface px-1.5 py-0.5 text-ink hover:bg-control"
        @mousedown.prevent
        @click="editor.chain().focus().addRowAfter().run()"
      >
        <Plus class="size-3" />加行
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-0.5 rounded-[5px] border border-line bg-surface px-1.5 py-0.5 text-ink hover:bg-control"
        @mousedown.prevent
        @click="editor.chain().focus().addColumnAfter().run()"
      >
        <Plus class="size-3" />加列
      </button>
      <button
        type="button"
        class="rounded-[5px] border border-line bg-surface px-1.5 py-0.5 text-ink hover:bg-control"
        @mousedown.prevent
        @click="editor.chain().focus().deleteRow().run()"
      >
        删行
      </button>
      <button
        type="button"
        class="rounded-[5px] border border-line bg-surface px-1.5 py-0.5 text-ink hover:bg-control"
        @mousedown.prevent
        @click="editor.chain().focus().deleteColumn().run()"
      >
        删列
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-0.5 rounded-[5px] border border-line bg-surface px-1.5 py-0.5 text-danger hover:bg-control"
        @mousedown.prevent
        @click="editor.chain().focus().deleteTable().run()"
      >
        <Trash2 class="size-3" />删表
      </button>
    </div>

    <!-- Compact inline mini toolbar on focus (for choice options) -->
    <div
      v-if="showToolbar && isInline && isFocused && editor"
      class="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface px-1.5 py-0.5"
    >
      <button
        type="button"
        title="波浪线"
        :class="btnClass(editor.isActive('wavyUnderline'))"
        @mousedown.prevent
        @click="toggleWave"
      >
        <Waves class="size-3" />
      </button>
      <button
        type="button"
        title="着重号"
        :class="btnClass(editor.isActive('emphasisDot'))"
        @mousedown.prevent
        @click="editor.chain().focus().toggleEmphasisDot().run()"
      >
        <span class="exam-emphasis-dot text-[11px] leading-none font-medium">点</span>
      </button>
      <button
        type="button"
        title="下划线"
        :class="btnClass(editor.isActive('underline'))"
        @mousedown.prevent
        @click="toggleUnderlineSingle"
      >
        <Underline class="size-3" />
      </button>
      <button
        type="button"
        title="加粗"
        :class="btnClass(editor.isActive('bold'))"
        @mousedown.prevent
        @click="editor.chain().focus().toggleBold().run()"
      >
        <Bold class="size-3" />
      </button>
      <button
        type="button"
        title="斜体"
        :class="btnClass(editor.isActive('italic'))"
        @mousedown.prevent
        @click="editor.chain().focus().toggleItalic().run()"
      >
        <Italic class="size-3" />
      </button>
      <button
        type="button"
        title="上标"
        :class="btnClass(editor.isActive('superscript'))"
        @mousedown.prevent
        @click="editor.chain().focus().toggleSuperscript().run()"
      >
        <Superscript class="size-3" />
      </button>
      <button
        type="button"
        title="下标"
        :class="btnClass(editor.isActive('subscript'))"
        @mousedown.prevent
        @click="editor.chain().focus().toggleSubscript().run()"
      >
        <Subscript class="size-3" />
      </button>
      <button
        type="button"
        title="插入图片"
        :class="btnClass(false)"
        @mousedown.prevent
        @click="imageInputRef?.click()"
      >
        <ImagePlus class="size-3" />
      </button>
      <button
        type="button"
        title="清除格式"
        :class="btnClass(false)"
        @mousedown.prevent
        @click="clearFormatting"
      >
        <Eraser class="size-3" />
      </button>
    </div>

    <EditorContent :editor="editor" />
  </div>
</template>

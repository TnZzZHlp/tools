import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import ExamPaperPreview from '@/components/exam-paper/ExamPaperPreview.vue'
import ExamRichEditor from '@/components/exam-paper/ExamRichEditor.vue'
import { tabIndicator, tabPanel } from '@/components/ui/tabs/styles'
import { buildExamDocxBytes, buildExamDocumentXml, EXAM_STATE_XML_PATH } from '@/lib/exam-paper/docxBuilder'
import {
  parseExamDocx,
  parseExamJson,
  parseExamQuestions,
  parseExamRichHtml,
  parseExamText,
} from '@/lib/exam-paper/parser'
import { createExamPaperEditor } from '@/composables/useExamPaperEditor'
import { isMobileDevice } from '@/lib/device'
import router from '@/router'
import { createSampleExamDocument } from '@/lib/exam-paper/presets'
import {
  buildRenderedParagraphs,
  computePaperNumbering,
  computePaperStats,
  formatGroupDelimiter,
  normalizeKnowledgePoints,
  prepareExamDocumentForExport,
  renderExamPlainText,
  splitEmbeddedOptions,
  toChineseNumeral,
  validateExamDocument,
} from '@/lib/exam-paper/render'
import {
  hasRichContent,
  parseRichTextBlocks,
  richTextToPlainText,
  sanitizeExamHtml,
} from '@/lib/exam-paper/richText'
import {
  createCompoundQuestion,
  createGroupChildQuestion,
  createQuestionGroup,
  createSection,
  createStandardQuestion,
  createSubQuestion,
  type ExamDocument,
} from '@/lib/exam-paper/types'
import { createZipBytes, readZipEntries } from '@/lib/exam-paper/zip'
import ExamPaperView from '@/views/ExamPaperView.vue'

describe('exam-paper helpers & numbering', () => {
  it('formats Chinese numerals, group delimiters, and knowledge points', () => {
    expect(toChineseNumeral(1)).toBe('一')
    expect(toChineseNumeral(10)).toBe('十')
    expect(toChineseNumeral(11)).toBe('十一')
    expect(toChineseNumeral(23)).toBe('二十三')

    expect(formatGroupDelimiter('chinese-paren', 1)).toBe('（一）')
    expect(formatGroupDelimiter('chinese-section', 2)).toBe('第二节')
    expect(formatGroupDelimiter('uppercase-letter', 3)).toBe('C')

    expect(normalizeKnowledgePoints('函数; 集合，不等式；\n单调性、')).toBe(
      '函数；集合；不等式；单调性',
    )
  })

  it('maintains global continuous numbering across standard, compound, and group questions', () => {
    const q1 = createStandardQuestion({ stem: '第1题' })
    const q2 = createCompoundQuestion({
      stem: '第2题母题',
      subQuestions: [createSubQuestion({ stem: '子题1' }), createSubQuestion({ stem: '子题2' })],
    })
    const g1Child1 = createGroupChildQuestion({ stem: '阅读题1' })
    const g1Child2 = createGroupChildQuestion({ stem: '阅读题2' })
    const group1 = createQuestionGroup({
      passage: '阅读材料A',
      questions: [g1Child1, g1Child2],
    })
    const g2Child1 = createGroupChildQuestion({ stem: '阅读题3' })
    const group2 = createQuestionGroup({
      passage: '阅读材料B',
      questions: [g2Child1],
    })
    const q6 = createStandardQuestion({ stem: '填空题', score: 10 })

    const doc: ExamDocument = {
      title: '测试试卷',
      sections: [
        createSection({
          title: '选择题',
          scoreMode: 'uniform',
          scorePerQuestion: 3,
          items: [q1, q2],
        }),
        createSection({
          title: '阅读理解',
          scoreMode: 'uniform',
          scorePerQuestion: 2,
          items: [group1, group2],
        }),
        createSection({ title: '解答题', scoreMode: 'per-question', items: [q6] }),
      ],
    }

    const { questionNumbers, groupIndexes } = computePaperNumbering(doc)
    expect(questionNumbers.get(q1.id)).toBe(1)
    expect(questionNumbers.get(q2.id)).toBe(2)
    expect(questionNumbers.get(g1Child1.id)).toBe(3)
    expect(questionNumbers.get(g1Child2.id)).toBe(4)
    expect(questionNumbers.get(g2Child1.id)).toBe(5)
    expect(questionNumbers.get(q6.id)).toBe(6)

    expect(groupIndexes.get(group1.id)).toBe(1)
    expect(groupIndexes.get(group2.id)).toBe(2)
  })
})

describe('exam-paper rendering & validation', () => {
  it('omits empty tags and formats options, compound steps, group exclusions, and per-question scores', () => {
    const doc: ExamDocument = {
      title: '期中测试',
      sections: [
        createSection({
          title: '选择题',
          scoreMode: 'uniform',
          scorePerQuestion: 3,
          items: [
            createStandardQuestion({
              stem: '下列值为 2 的是',
              options: [
                { label: 'A', text: '1+1' },
                { label: 'B', text: '1+2' },
                { label: 'C', text: '1+3' },
                { label: 'D', text: '1+4' },
              ],
              difficulty: '',
              knowledgePoints: '',
              answer: 'A',
              analysis: '',
              steps: [],
            }),
            createCompoundQuestion({
              stem: '母题题干',
              difficulty: '较难',
              knowledgePoints: '函数；导数',
              subQuestions: [
                createSubQuestion({
                  stem: '第一问',
                  answer: '1',
                  analysis: '第一问解析',
                  steps: ['步骤甲', '步骤乙'],
                }),
                createSubQuestion({
                  stem: '第二问',
                  answer: '2',
                  analysis: '第二问解析',
                  steps: [],
                }),
              ],
            }),
          ],
        }),
        createSection({
          title: '阅读理解',
          scoreMode: 'uniform',
          scorePerQuestion: 2,
          items: [
            createQuestionGroup({
              delimiterStyle: 'uppercase-letter',
              passage: 'Passage content here.',
              questions: [
                createGroupChildQuestion({
                  stem: 'Child question',
                  options: [
                    { label: 'A', text: 'opt1' },
                    { label: 'B', text: 'opt2' },
                  ],
                  answer: 'A',
                  analysis: 'Child analysis',
                }),
              ],
            }),
          ],
        }),
        createSection({
          title: '解答题',
          scoreMode: 'per-question',
          items: [
            createStandardQuestion({
              stem: '计算结果',
              score: 10,
              answer: '42',
            }),
          ],
        }),
      ],
    }

    const paragraphs = buildRenderedParagraphs(doc)
    const lines = paragraphs.map((p) => p.text)

    expect(lines[0]).toBe('期中测试')
    expect(lines).toContain('一、选择题（每小题3分）')
    expect(lines).toContain('1.下列值为 2 的是')
    expect(lines).toContain('A.1+1')
    expect(lines).toContain('B.1+2')
    expect(lines).toContain('C.1+3')
    expect(lines).toContain('D.1+4')
    const q1Start = lines.indexOf('1.下列值为 2 的是')
    const q2Start = lines.indexOf('2.母题题干')
    const q1Lines = lines.slice(q1Start, q2Start)
    expect(q1Lines.some((line) => line.startsWith('【难度】'))).toBe(false)
    expect(q1Lines.some((line) => line.startsWith('【知识点】'))).toBe(false)
    expect(q1Lines.some((line) => line.startsWith('【解析】'))).toBe(false)

    // Compound sub-question steps appear immediately after their sub-question analysis
    const sub1AnalysisIdx = lines.indexOf('（1）第一问解析')
    expect(sub1AnalysisIdx).toBeGreaterThan(-1)
    expect(lines[sub1AnalysisIdx + 1]).toBe('【步骤1】步骤甲')
    expect(lines[sub1AnalysisIdx + 2]).toBe('【步骤2】步骤乙')
    expect(lines[sub1AnalysisIdx + 3]).toBe('（2）第二问解析')

    // Group section
    expect(lines).toContain('A')
    expect(lines).toContain('Passage content here.')
    expect(lines).toContain('3.Child question')
    expect(lines).toContain('A.opt1')
    expect(lines).toContain('B.opt2')

    // Per-question score dot uses half-width before （本题10分）
    expect(lines).toContain('4.（本题10分）计算结果')
  })

  it('validates missing title, empty group passage, and warning conditions', () => {
    const doc: ExamDocument = {
      title: ' ',
      sections: [
        createSection({
          title: '阅读理解',
          scoreMode: 'uniform',
          scorePerQuestion: undefined,
          items: [
            createQuestionGroup({
              passage: '',
              questions: [
                createGroupChildQuestion({
                  stem: '题干',
                  analysis: '',
                  steps: ['第一步'],
                }),
              ],
            }),
          ],
        }),
      ],
    }

    const issues = validateExamDocument(doc)
    const codes = issues.map((item) => item.code)
    expect(codes).toContain('empty-title')
    expect(codes).toContain('missing-uniform-score')
    expect(codes).toContain('empty-group-passage')
    expect(codes).toContain('steps-without-analysis')

    const passageIssue = issues.find((item) => item.code === 'empty-group-passage')
    expect(passageIssue?.severity).toBe('error')
  })

  it('splits embedded A/B/C/D options pasted into a stem textarea', () => {
    const vertical = splitEmbeddedOptions(
      '下列选项正确的是（ ）\nA．甲项\nB．乙项\nC．丙项\nD．丁项',
    )
    expect(vertical).toEqual({
      stem: '下列选项正确的是（ ）',
      options: [
        { label: 'A', text: '甲项' },
        { label: 'B', text: '乙项' },
        { label: 'C', text: '丙项' },
        { label: 'D', text: '丁项' },
      ],
    })

    const twoCols = splitEmbeddedOptions('计算结果为（ ）\nA. 1    B. 2\nC. 3    D. 4')
    expect(twoCols?.options.length).toBe(4)

    expect(splitEmbeddedOptions('这是一道没有选项的填空题________。')).toBeNull()
  })

  it('prepares student-only and skip-empty export documents cleanly', () => {
    const sample = createSampleExamDocument()
    const firstSec = sample.sections[0]
    firstSec?.items.push(createStandardQuestion({ stem: '   ', answer: 'C' }))

    const studentOnly = prepareExamDocumentForExport(sample, {
      includeAnswers: false,
      skipEmptyQuestions: true,
    })
    const plain = renderExamPlainText(studentOnly)
    expect(plain).not.toContain('【答案】')
    expect(plain).not.toContain('【解析】')
    expect(plain).not.toContain('【难度】')
    expect(plain).not.toContain('【知识点】')
    expect(computePaperStats(studentOnly).questionCount).toBe(
      computePaperStats(createSampleExamDocument()).questionCount,
    )
  })
})

describe('exam-paper docx builder & parser round-trip', () => {
  it('builds a valid OOXML docx archive with A4 geometry and XML escaping', async () => {
    const sample = createSampleExamDocument()
    const firstItem = sample.sections[0]?.items[0]
    if (firstItem && firstItem.kind === 'standard') {
      firstItem.stem = '比较 a < b & c > d 的大小 "test"'
    }

    const docXml = buildExamDocumentXml(sample)
    expect(docXml).toContain('a &lt; b &amp; c &gt; d')
    expect(docXml).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
    expect(docXml).toContain(
      '<w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/>',
    )
    expect(docXml).toContain('<w:docGrid w:type="lines" w:linePitch="312"/>')

    const bytes = buildExamDocxBytes(sample)
    expect(bytes[0]).toBe(0x50) // 'P'
    expect(bytes[1]).toBe(0x4b) // 'K'
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)

    const entries = await readZipEntries(bytes)
    expect(entries.has('[Content_Types].xml')).toBe(true)
    expect(entries.has('_rels/.rels')).toBe(true)
    expect(entries.has('word/_rels/document.xml.rels')).toBe(true)
    expect(entries.has('word/document.xml')).toBe(true)
    expect(entries.has('word/styles.xml')).toBe(true)
    expect(entries.has('word/settings.xml')).toBe(true)
    expect(entries.has('word/fontTable.xml')).toBe(true)
    expect(entries.has('docProps/core.xml')).toBe(true)
    expect(entries.has('docProps/app.xml')).toBe(true)

    const reparsed = await parseExamDocx(bytes)
    expect(reparsed.title).toBe(sample.title)
    expect(reparsed.sections.length).toBe(sample.sections.length)
    expect(computePaperStats(reparsed).questionCount).toBe(computePaperStats(sample).questionCount)
    expect(renderExamPlainText(reparsed)).toBe(renderExamPlainText(sample))
  })

  it('parses LLM JSON without ids and plain text templates', () => {
    const jsonDoc = parseExamJson(
      JSON.stringify({
        title: 'AI 组卷测试',
        sections: [
          {
            title: '选择题',
            scoreMode: 'uniform',
            scorePerQuestion: 5,
            items: [
              {
                stem: '1+1=?',
                options: ['A．1', 'B．2'],
                difficulty: '容易',
                answer: 'B',
              },
            ],
          },
        ],
      }),
    )

    expect(jsonDoc.title).toBe('AI 组卷测试')
    expect(jsonDoc.sections[0]?.items[0]?.kind).toBe('standard')

    const textDoc = parseExamText(
      [
        '随堂小测',
        '一、选择题（每小题4分）',
        '1．题干内容',
        'A．甲',
        'B．乙',
        '【难度】一般',
        '【知识点】基础；逻辑',
        '【答案】A',
      ].join('\n'),
    )
    expect(textDoc.title).toBe('随堂小测')
    expect(textDoc.sections[0]?.scorePerQuestion).toBe(4)
    expect(computePaperStats(textDoc).totalScore).toBe(4)
  })
})

describe('ExamPaperView UX', () => {
  it('supports manual authoring accelerators, undo, live preview sync, and docx export', async () => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear()
    }
    const createObjectURLSpy = vi.fn(() => 'blob:mock-docx')
    const revokeObjectURLSpy = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURLSpy, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURLSpy, configurable: true })

    const routerSource = readFileSync(resolve(process.cwd(), 'src/router/index.ts'), 'utf8')
    expect(routerSource).toMatch(
      /path:\s*'\/tools\/exam-paper'[^}]*?meta:\s*\{[^}]*fullscreen:\s*true[^}]*\}/,
    )

    const wrapper = mount(ExamPaperView, {
      attachTo: document.body,
      global: {
        stubs: {
          RouterLink: {
            props: ['to'],
            template: '<a :href="to"><slot /></a>',
          },
        },
      },
    })

    try {
      expect(wrapper.classes()).toContain('lg:h-[100dvh]')
      expect(wrapper.find('a[href="/"]').exists()).toBe(true)
      // First-time visit opens a clean blank paper at question 1 ready to type immediately
      expect((wrapper.get('#exam-title').element as HTMLInputElement).value).toBe('未命名试卷')
      expect(wrapper.text()).toContain('排版实时预览')
      expect(wrapper.text()).toContain('1 题')

      // Update paper title and question 1 stem, verify live preview updates
      await wrapper.get('#exam-title').setValue('单元测试专用试卷')
      const stemEditor = wrapper.findComponent(ExamRichEditor)
      stemEditor.vm.$emit('update:modelValue', '以下哪一项是正确的？（ ）')
      await nextTick()
      expect(wrapper.text()).toContain('单元测试专用试卷')
      expect(wrapper.text()).toContain('以下哪一项是正确的？（ ）')

      // 【答案】【难度】【知识点】【解析】 are hidden from the question area by default, while quick symbol buttons are available
      const editorRegion = wrapper.get('[aria-label="试题聚焦编辑区"]')
      expect(editorRegion.text()).not.toContain('【答案】')
      expect(editorRegion.text()).not.toContain('【难度】')
      expect(editorRegion.text()).not.toContain('【知识点】')
      expect(editorRegion.text()).not.toContain('【解析】')
      expect(wrapper.findAll('button').find((btn) => btn.text().trim() === '±')).toBeDefined()
      expect(
        editorRegion.findAll('button').find((btn) => btn.text().trim() === '较难'),
      ).toBeUndefined()

      // Rapid-entry "写下一题" adds question 2 and updates numbering
      const addNextBtn = wrapper.findAll('button').find((btn) => btn.text().includes('写下一题'))
      expect(addNextBtn).toBeDefined()
      await addNextBtn?.trigger('click')
      expect(wrapper.text()).toContain('2 题')

      // Undo restores question count back to 1
      const undoBtn = wrapper.findAll('button').find((btn) => btn.text().includes('撤销'))
      expect(undoBtn).toBeDefined()
      await undoBtn?.trigger('click')
      expect(wrapper.text()).toContain('1 题')

      // Open export dialog and download Word file (1 file since no answers entered)
      const exportBtn = wrapper
        .findAll('button')
        .find((btn) => btn.text().includes('下载 Word 试卷'))
      expect(exportBtn).toBeDefined()
      await exportBtn?.trigger('click')
      await nextTick()

      const confirmDownloadBtn = Array.from(document.querySelectorAll('button')).find((btn) =>
        btn.textContent?.includes('立即下载 Word'),
      )
      expect(confirmDownloadBtn).toBeDefined()
      confirmDownloadBtn?.click()
      await nextTick()

      expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
      expect(clickSpy).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.unmount()
      clickSpy.mockRestore()
    }
  })

  it('keeps Tabs indicator valid and renders formatted preview without plain-text tab', async () => {
    expect(tabIndicator).not.toContain('reka-tabs-indicator-thickness')
    expect(tabIndicator).toContain('h-[var(--active-tab-height)]')
    expect(tabIndicator).toContain('w-[var(--active-tab-width)]')
    expect(tabPanel).toContain('data-selected:motion-safe:animate-panel-in')

    const sample = createSampleExamDocument()
    const wrapper = mount(ExamPaperPreview, {
      props: {
        doc: sample,
        errorCount: 0,
        warningCount: 0,
      },
    })

    expect(wrapper.findAll('[role="tab"]').length).toBe(0)
    expect(wrapper.text()).not.toContain('纯文本')
    expect(wrapper.text()).toContain('排版实时预览')
    expect(wrapper.text()).toContain(sample.title)
  })
})

describe('exam-paper rich text formatting, paste sanitization, and docx round-trip', () => {
  const TINY_PNG_DATA_URL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  it('sanitizes Word/WPS/web HTML keeping wavy underline, emphasis dot, colors, alignment, indent, images, and tables while dropping foreign fonts', () => {
    const wordHtml = `
      <p style="font-family: 'Microsoft YaHei'; font-size: 18pt; text-align: center; color: #000000; background-color: #ffffff;">
        <span style="text-decoration: underline; text-underline: wave;">波浪线句子</span>与
        <span style="text-emphasis: dot; -webkit-text-emphasis: dot;">加点</span>字，
        <b style="color: #dc2626;">红字加粗</b>
        <span style="background-color: #fef08a;">高亮</span>
        H<sub>2</sub>O 与 x<sup>2</sup>
      </p>
      <p style="text-indent: 2em;">首行缩进材料段落<img src="${TINY_PNG_DATA_URL}" alt="示例图" width="80" height="40" /></p>
      <table><tbody><tr><th>项目</th><th>数值</th></tr><tr><td>A</td><td>10</td></tr></tbody></table>
    `

    const cleaned = sanitizeExamHtml(wordHtml)
    // Foreign font/size/default black/white bg stripped
    expect(cleaned).not.toContain('Microsoft YaHei')
    expect(cleaned).not.toContain('18pt')
    expect(cleaned).not.toContain('#000000')
    expect(cleaned).not.toContain('#ffffff')
    // Semantic formatting preserved
    expect(cleaned).toContain('data-underline="wave"')
    expect(cleaned).toContain('data-emphasis="dot"')
    expect(cleaned).toContain('<strong>')
    expect(cleaned).toContain('#DC2626')
    expect(cleaned).toContain('#FEF08A')
    expect(cleaned).toContain('<sub>2</sub>')
    expect(cleaned).toContain('<sup>2</sup>')
    expect(cleaned).toContain('text-align: center')
    expect(cleaned).toContain('data-indent="2"')
    expect(cleaned).toContain(TINY_PNG_DATA_URL)
    expect(cleaned).toContain('<table>')
    expect(hasRichContent(`<p><img src="${TINY_PNG_DATA_URL}"></p>`)).toBe(true)
    expect(richTextToPlainText(cleaned)).toContain('波浪线句子')
    expect(parseRichTextBlocks(cleaned).length).toBe(3)
  })

  it('returns plain text when pasted HTML has no semantic formatting', () => {
    const plainWordHtml = `<p style="font-family: SimSun; font-size: 10.5pt; color: rgb(0, 0, 0);">普通纯文本题目</p>`
    expect(sanitizeExamHtml(plainWordHtml)).toBe('普通纯文本题目')
  })

  it('parses full pasted rich HTML exam preserving wavy underline, emphasis dot, options, and tables', () => {
    const html = `
      <p>语文测试卷</p>
      <p>一、现代文阅读（每小题3分）</p>
      <p>1.下列句子中<span style="text-emphasis: dot;">加点</span>词解释和<span style="text-decoration: underline wavy;">画波浪线</span>句分析正确的是（  ）</p>
      <p>A.<u>选项一</u>正确</p>
      <p>B.<b>选项二</b>正确</p>
      <table><tbody><tr><th>朝代</th><th>作者</th></tr><tr><td>唐</td><td>杜甫</td></tr></tbody></table>
    `
    const parsed = parseExamRichHtml(html)
    expect(parsed.title).toBe('语文测试卷')
    expect(parsed.sections).toHaveLength(1)
    const q1 = parsed.sections[0]?.items[0]
    expect(q1?.kind).toBe('standard')
    if (!q1 || q1.kind !== 'standard') throw new Error('Expected standard question')
    expect(q1.stem).toContain('data-emphasis="dot"')
    expect(q1.stem).toContain('data-underline="wave"')
    expect(q1.stem).toContain('<table>')
    expect(q1.options).toHaveLength(2)
    expect(q1.options[0]?.text).toContain('<u>选项一</u>')
    expect(q1.options[1]?.text).toContain('<strong>选项二</strong>')
  })

  it('exports rich formatting, images, and tables to OOXML docx and round-trips via parseExamDocx', async () => {
    const richStem = sanitizeExamHtml(`
      <p style="text-align: center;"><span data-underline="wave">波浪句</span>与<span data-emphasis="dot">着重</span>和<b>粗体</b>x<sup>2</sup><span style="color:#DC2626;">红</span><mark data-color="#FEF08A">亮</mark></p>
      <p style="text-indent: 2em;">第二段带图<img src="${TINY_PNG_DATA_URL}" alt="图1" width="60" height="30"></p>
      <table><tbody><tr><th>列1</th><th>列2</th></tr><tr><td>值1</td><td>值2</td></tr></tbody></table>
    `)

    const doc: ExamDocument = {
      title: '富文本往返测试卷',
      sections: [
        createSection({
          title: '综合题',
          scoreMode: 'uniform',
          scorePerQuestion: 5,
          items: [
            createStandardQuestion({
              stem: richStem,
              options: [{ label: 'A', text: '<p><span data-emphasis="dot">甲</span>选项</p>' }],
            }),
          ],
        }),
      ],
    }

    const xml = buildExamDocumentXml(doc)
    expect(xml).toContain('<w:u w:val="wave"/>')
    expect(xml).toContain('<w:em w:val="dot"/>')
    expect(xml).toContain('<w:b/>')
    expect(xml).toContain('<w:vertAlign w:val="superscript"/>')
    expect(xml).toContain('<w:color w:val="DC2626"/>')
    expect(xml).toContain('w:fill="FEF08A"')
    expect(xml).toContain('<w:jc w:val="center"/>')
    expect(xml).toContain('w:firstLineChars="200"')
    expect(xml).toContain('<w:drawing>')
    expect(xml).toContain('<w:tbl>')

    // Full ZIP archive check + round-trip parseExamDocx
    const bytes = buildExamDocxBytes(doc)
    const entries = await readZipEntries(bytes)
    expect(entries.has('word/media/image1.png')).toBe(true)

    const reparsed = await parseExamDocx(bytes)
    expect(reparsed.title).toBe('富文本往返测试卷')
    const item = reparsed.sections[0]?.items[0]
    expect(item?.kind).toBe('standard')
    if (!item || item.kind !== 'standard') throw new Error('Expected standard question')
    expect(item.stem).toContain('data-underline="wave"')
    expect(item.stem).toContain('data-emphasis="dot"')
    expect(item.stem).toContain('<strong>粗体</strong>')
    expect(item.stem).toContain('<sup>2</sup>')
    expect(item.stem).toContain('#DC2626')
    expect(item.stem).toContain('#FEF08A')
    expect(item.stem).toContain('data-indent="2"')
    expect(item.stem).toContain('data:image/png;base64,')
    expect(item.stem).toContain('<table>')
    expect(item.options[0]?.text).toContain('data-emphasis="dot"')

    // Preview renders rich markup safely
    const preview = mount(ExamPaperPreview, {
      props: { doc, errorCount: 0, warningCount: 0 },
    })
    expect(preview.html()).toContain('data-underline="wave"')
    expect(preview.html()).toContain('data-emphasis="dot"')
    expect(preview.html()).toContain('<table')
    expect(preview.html()).toContain('<img')
  })

  it('losslessly restores exported docx template (including compound, group, scores, and tags) and respects external Word edits', async () => {
    const sample = createSampleExamDocument()
    const bytes = buildExamDocxBytes(sample)
    const entries = await readZipEntries(bytes)
    expect(entries.has(EXAM_STATE_XML_PATH)).toBe(true)

    // 1. Re-importing the untouched exported docx restores exact structure and fields
    const restored = await parseExamDocx(bytes)
    expect(restored.title).toBe(sample.title)
    expect(restored.sections.length).toBe(sample.sections.length)
    expect(restored.sections.map((s) => ({ title: s.title, mode: s.scoreMode }))).toEqual(
      sample.sections.map((s) => ({ title: s.title, mode: s.scoreMode })),
    )
    expect(renderExamPlainText(restored)).toBe(renderExamPlainText(sample))

    // 2. Student-only export snapshot must NOT leak answers or analysis
    const studentPrepared = prepareExamDocumentForExport(sample, { includeAnswers: false })
    const studentBytes = buildExamDocxBytes(studentPrepared)
    const studentEntries = await readZipEntries(studentBytes)
    const studentStateXml = new TextDecoder('utf-8').decode(studentEntries.get(EXAM_STATE_XML_PATH))
    expect(studentStateXml).not.toContain('【答案】')
    const restoredStudent = await parseExamDocx(studentBytes)
    expect(renderExamPlainText(restoredStudent)).not.toContain('【答案】')

    // 3. If teacher edited the exported docx in Word/WPS, bodyHash mismatches and parser reads updated body XML
    const docXml = new TextDecoder('utf-8').decode(entries.get('word/document.xml'))
    const editedXml = docXml.replace(sample.title, '老师在Word里改过的新标题')
    const repackEntries = Array.from(entries.entries()).map(([name, data]) => ({
      name,
      data: name === 'word/document.xml' ? editedXml : data,
    }))
    const editedDocxBytes = createZipBytes(repackEntries)
    const reparsedEdited = await parseExamDocx(editedDocxBytes)
    expect(reparsedEdited.title).toBe('老师在Word里改过的新标题')
  })
})

describe('exam-paper paste single or multiple questions recognition & append', () => {
  it('recognizes a single unnumbered choice question with flexible tags and score prefix', () => {
    const raw = [
      '（3分）下列关于细胞呼吸的说法正确的是（ ）',
      'A. 细胞呼吸只在线粒体中进行',
      'B. 有氧呼吸产生大量 ATP',
      'C. 无氧呼吸不释放能量',
      'D. 乳酸发酵产生二氧化碳',
      '答案：B',
      '解析：有氧呼吸在线粒体和细胞质基质中进行，释放大量能量。',
      '难度：较易',
      '知识点：细胞呼吸，能量代谢',
    ].join('\n')

    const res = parseExamQuestions(raw)
    expect(res.hasExplicitSections).toBe(false)
    expect(res.questionCount).toBe(1)
    expect(res.items.length).toBe(1)

    const q = res.items[0]
    expect(q?.kind).toBe('standard')
    if (!q || q.kind !== 'standard') throw new Error('Expected standard question')
    expect(q.score).toBe(3)
    expect(q.stem).toBe('下列关于细胞呼吸的说法正确的是（ ）')
    expect(q.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D'])
    expect(q.options[1]?.text).toBe('有氧呼吸产生大量 ATP')
    expect(q.answer).toBe('B')
    expect(q.analysis).toContain('有氧呼吸在线粒体')
    expect(q.difficulty).toBe('较易')
    expect(q.knowledgePoints).toBe('细胞呼吸；能量代谢')
  })

  it('recognizes a single unnumbered compound question and inline-option choice question', () => {
    const compoundRaw = [
      '已知函数 f(x) = x^2 - 2x + 1。',
      '（1）求 f(x) 的最小值；',
      '（2）解不等式 f(x) > 4。',
    ].join('\n')

    const compoundRes = parseExamQuestions(compoundRaw)
    expect(compoundRes.questionCount).toBe(1)
    const cq = compoundRes.items[0]
    expect(cq?.kind).toBe('compound')
    if (!cq || cq.kind !== 'compound') throw new Error('Expected compound question')
    expect(cq.stem).toContain('f(x) = x^2 - 2x + 1')
    expect(cq.subQuestions.length).toBe(2)
    expect(cq.subQuestions[0]?.stem).toBe('求 f(x) 的最小值；')

    const inlineChoice = parseExamQuestions('下列属于金属元素的是（ ） A. 氧 B. 铁 C. 碳 D. 氮')
    expect(inlineChoice.questionCount).toBe(1)
    const iq = inlineChoice.items[0]
    expect(iq?.kind).toBe('standard')
    if (!iq || iq.kind !== 'standard') throw new Error('Expected standard question')
    expect(iq.stem).toBe('下列属于金属元素的是（ ）')
    expect(iq.options).toEqual([
      { label: 'A', text: '氧' },
      { label: 'B', text: '铁' },
      { label: 'C', text: '碳' },
      { label: 'D', text: '氮' },
    ])
  })

  it('recognizes multiple numbered and unnumbered questions (with or without blank lines)', () => {
    const unnumberedChoices = [
      '题目甲（ ）',
      'A. 一  B. 二  C. 三  D. 四',
      '答案：A',
      '题目乙（ ）',
      'A. 五  B. 六  C. 七  D. 八',
      '答案：D',
    ].join('\n')

    const resChoices = parseExamQuestions(unnumberedChoices)
    expect(resChoices.questionCount).toBe(2)
    const choice1 = resChoices.items[0]
    const choice2 = resChoices.items[1]
    expect(choice1?.kind).toBe('standard')
    expect(choice2?.kind).toBe('standard')
    if (choice1?.kind !== 'standard' || choice2?.kind !== 'standard') {
      throw new Error('Expected standard questions')
    }
    expect(choice1.stem).toBe('题目甲（ ）')
    expect(choice1.answer).toBe('A')
    expect(choice2.stem).toBe('题目乙（ ）')
    expect(choice2.answer).toBe('D')

    const blankSeparatedEssays = [
      '请简述光合作用光反应阶段的主要过程。',
      '',
      '请简述光合作用暗反应阶段的主要过程。',
    ].join('\n')

    const resEssays = parseExamQuestions(blankSeparatedEssays)
    expect(resEssays.questionCount).toBe(2)
    expect(resEssays.items.map((it) => (it.kind === 'standard' ? it.stem : ''))).toEqual([
      '请简述光合作用光反应阶段的主要过程。',
      '请简述光合作用暗反应阶段的主要过程。',
    ])
  })

  it('preserves rich formatting and blank-line splits when pasting rich HTML questions', () => {
    const html = [
      '<p>请赏析文中<u data-underline="wave">画波浪线句子</u>的表达效果。</p>',
      '<p></p>',
      '<p>下列对<span data-emphasis="dot">加点词</span>解释正确的一项是（ ）</p>',
      '<p>A. 解释一</p>',
      '<p>B. 解释二</p>',
    ].join('')

    const res = parseExamQuestions(html)
    expect(res.questionCount).toBe(2)
    const first = res.items[0]
    const second = res.items[1]
    expect(first?.kind).toBe('standard')
    expect(second?.kind).toBe('standard')
    if (first?.kind !== 'standard' || second?.kind !== 'standard') {
      throw new Error('Expected standard questions')
    }
    expect(first.stem).toContain('data-underline="wave"')
    expect(second.stem).toContain('data-emphasis="dot"')
    expect(second.options.length).toBe(2)
  })

  it('recognizes explicit sections and group passages in pasted snippets', () => {
    const raw = [
      '一、选择题（每小题2分）',
      '1. 题干一（ ）',
      'A. 甲  B. 乙',
      '二、阅读理解',
      '（一）阅读下面短文。',
      '短文内容第一段。',
      '2. 短文主旨是（ ）',
      'A. 主题一  B. 主题二',
    ].join('\n')

    const res = parseExamQuestions(raw)
    expect(res.hasExplicitSections).toBe(true)
    expect(res.sections.length).toBe(2)
    expect(res.questionCount).toBe(2)
    expect(res.sections[1]?.items[0]?.kind).toBe('group')
  })

  it('appends recognized items into target section, replaces single blank placeholder, reveals answer fields, and supports undo', () => {
    const editor = createExamPaperEditor()
    editor.loadPresetDocument('empty')
    const firstSec = editor.doc.value.sections[0]
    expect(firstSec).toBeDefined()
    if (!firstSec) throw new Error('Expected initial section')

    // Initial blank section has 1 empty placeholder question
    expect(firstSec.items.length).toBe(1)

    const batch1 = parseExamQuestions('题干一（ ）\nA. 甲\nB. 乙\n答案：A')
    const added1 = editor.appendItemsToSection(firstSec.id, batch1.items)
    expect(added1).toBe(1)
    // Empty placeholder was replaced rather than kept
    expect(firstSec.items.length).toBe(1)
    expect(editor.advancedFields.value.answer).toBe(true)

    const batch2 = parseExamQuestions('1. 题干二（ ）\nA. 丙\nB. 丁\n2. 题干三（ ）\nA. 戊\nB. 己')
    const added2 = editor.appendItemsToSection(firstSec.id, batch2.items)
    expect(added2).toBe(2)
    expect(firstSec.items.length).toBe(3)

    // Undo cleanly restores state before batch2
    expect(editor.undo()).toBe(true)
    expect(editor.doc.value.sections[0]?.items.length).toBe(1)
  })

  it('detects mobile devices and intercepts /tools/exam-paper to /desktop-only on mobile', async () => {
    expect(
      isMobileDevice({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        isCoarseNarrowViewport: false,
      }),
    ).toBe(true)
    expect(
      isMobileDevice({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        isCoarseNarrowViewport: false,
      }),
    ).toBe(false)

    const uaSpy = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      )

    try {
      await router.push('/tools/exam-paper')
      await router.isReady()
      expect(router.currentRoute.value.name).toBe('desktop-only')
      expect(router.currentRoute.value.query.from).toBe('/tools/exam-paper')
    } finally {
      uaSpy.mockRestore()
    }

    // On desktop, navigating to /desktop-only?from=/tools/exam-paper redirects back to /tools/exam-paper
    await router.push('/')
    await router.push('/desktop-only?from=/tools/exam-paper')
    expect(router.currentRoute.value.path).toBe('/tools/exam-paper')
  })
})

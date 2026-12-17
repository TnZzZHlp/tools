import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Locator } from '@playwright/test'

import { createZipBytes, readZipEntries } from '../src/lib/exam-paper/zip'

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function pasteRichHtml(target: Locator, html: string, plainText = '') {
  await target.click()
  await target.evaluate(
    (el, payload) => {
      const dt = new DataTransfer()
      dt.setData('text/html', payload.html)
      dt.setData('text/plain', payload.plainText)
      const event = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      })
      el.dispatchEvent(event)
    },
    { html, plainText },
  )
}

// /tools/exam-paper 已从路由移除，保留用例以便后续重新挂载路由时恢复启用
test.describe.skip('Exam Paper Tool End-to-End', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/tools/exam-paper')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await expect(page.locator('#exam-title')).toBeVisible()
  })

  test('1. 单题粘贴 Word/WPS 富文本：清洗脏字号字体并保留波浪线、着重号、上下标、颜色、高亮、对齐、缩进、图片和表格', async ({
    page,
  }) => {
    await page.locator('#exam-title').fill('2026年春季语文期中试卷')

    const stemEditor = page.locator('#focused-standard-stem')
    const wordHtml = `
      <p style="font-family: 'Microsoft YaHei'; font-size: 18pt; text-align: center; color: #000000; background-color: #ffffff;">
        下列句子中<span style="text-decoration: underline; text-underline: wave;">画波浪线的句子</span>与
        <span style="text-emphasis: dot; -webkit-text-emphasis: dot;">加点</span>字、
        <b style="color: #dc2626;">红字加粗</b>、
        <span style="background-color: #fef08a;">荧光高亮</span>、
        H<sub>2</sub>O 与 x<sup>2</sup> 表述正确的是（  ）
      </p>
      <p style="text-indent: 2em;">首行缩进材料段落<img src="${TINY_PNG_DATA_URL}" alt="示意小图" width="48" height="24" /></p>
      <table><tbody><tr><th>朝代</th><th>诗人</th></tr><tr><td>唐</td><td>杜甫</td></tr></tbody></table>
    `

    await pasteRichHtml(stemEditor, wordHtml, 'fallback plain text')

    // 1. 验证编辑区所见即所得保留全部语义格式，并洗掉外部字体字号
    const editorHtml = await stemEditor.innerHTML()
    expect(editorHtml).toContain('data-underline="wave"')
    expect(editorHtml).toContain('data-emphasis="dot"')
    expect(editorHtml).toContain('<strong>')
    expect(editorHtml).toMatch(/#DC2626|rgb\(220,\s*38,\s*38\)/i)
    expect(editorHtml).toMatch(/#FEF08A|rgb\(254,\s*240,\s*138\)/i)
    expect(editorHtml).toContain('<sub>2</sub>')
    expect(editorHtml).toContain('<sup>2</sup>')
    expect(editorHtml).toContain('text-align: center')
    expect(editorHtml).toContain('data-indent="2"')
    expect(editorHtml).toContain('<img')
    expect(editorHtml).toContain('<table')
    expect(editorHtml).not.toContain('Microsoft YaHei')
    expect(editorHtml).not.toContain('18pt')

    // 2. 验证右侧「排版实时预览」同步渲染全部格式
    const preview = page.locator('.exam-rich-content').last()
    await expect(preview).toContainText('2026年春季语文期中试卷')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('画波浪线的句子')
    await expect(preview.locator('[data-emphasis="dot"]')).toHaveText('加点')
    await expect(preview.locator('table')).toBeVisible()
    await expect(preview.locator('img')).toBeVisible()

    // 3. 测试选择题选项粘贴保留格式（波浪线、着重号）
    const addOptionsBtn = page.getByRole('button', { name: /添加 A\/B\/C\/D 选项/ })
    if (await addOptionsBtn.isVisible()) {
      await addOptionsBtn.click()
    }
    const optionEditors = page
      .locator('[aria-label="试题聚焦编辑区"]')
      .locator('.ProseMirror')
    // 第 0 个是题干，第 1 个是选项 A
    const optA = optionEditors.nth(1)
    await pasteRichHtml(
      optA,
      `<p><span style="text-emphasis: dot;">甲</span>处用了<span style="text-decoration: underline wavy;">比喻修辞</span></p>`,
    )
    await expect(preview).toContainText('A.甲处用了比喻修辞')
    await expect(preview.locator('[data-emphasis="dot"]').filter({ hasText: '甲' })).toBeVisible()
  })

  test('2. 整卷粘贴富文本导入：识别大题/题号/选项并完整保留格式', async ({ page }) => {
    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('tab', { name: '粘贴试卷文字' }).click()

    const dialogEditor = page.getByRole('dialog').locator('.ProseMirror')
    const fullExamHtml = `
      <p>整卷富文本导入测试卷</p>
      <p>一、现代文阅读（每小题3分）</p>
      <p>1.下列对<span style="text-emphasis: dot;">加点</span>字与<span style="text-decoration: underline wavy;">波浪线句子</span>理解正确的是（  ）</p>
      <p>A.<u>选项一</u>表述准确</p>
      <p>B.<b>选项二</b>表述准确</p>
      <table><tbody><tr><th>项目</th><th>说明</th></tr><tr><td>修辞</td><td>拟人</td></tr></tbody></table>
      <p>2.写出 H<sub>2</sub>O 的相对分子质量。</p>
    `
    await pasteRichHtml(dialogEditor, fullExamHtml)

    await expect(page.getByRole('dialog')).toContainText('已识别：整卷富文本导入测试卷')
    await expect(page.getByRole('dialog')).toContainText('1 个大题')
    await expect(page.getByRole('dialog')).toContainText('2 道题')

    await page.getByRole('button', { name: '替换当前试卷' }).click()

    await expect(page.locator('#exam-title')).toHaveValue('整卷富文本导入测试卷')
    const preview = page.locator('.exam-rich-content').last()
    await expect(preview.locator('[data-emphasis="dot"]')).toHaveText('加点')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('波浪线句子')
    await expect(preview.locator('table')).toBeVisible()
    await expect(preview.locator('sub')).toHaveText('2')
  })

  test('3. 完整生命周期：录入富文本 → 导出 Word (.docx) → 清空浏览器缓存 → 重新导入无损恢复 → 外部 Word 修改后再导入降级解析', async ({
    page,
  }) => {
    // Step A: 先通过整卷粘贴快速构造含富文本、图片、表格和答案的试卷
    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('tab', { name: '粘贴试卷文字' }).click()

    const dialogEditor = page.getByRole('dialog').locator('.ProseMirror')
    const examHtml = `
      <p>高一语文期末测试卷</p>
      <p>一、选择题（每小题4分）</p>
      <p>1.下列<span style="text-emphasis: dot;">加点</span>词语和<span style="text-decoration: underline wavy;">画线语句</span>分析正确的是（  ）</p>
      <p>A.<span style="color: #dc2626;">红色重点</span>选项</p>
      <p>B.<mark data-color="#FEF08A">高亮提示</mark>选项</p>
      <p>【答案】A</p>
      <p>【解析】结合语境分析<img src="${TINY_PNG_DATA_URL}" alt="解析图" width="40" height="20" /></p>
      <p>二、材料阅读题</p>
      <p>（一）</p>
      <p style="text-indent: 2em;">这是材料第一段，带有首行缩进。</p>
      <table><tbody><tr><th>年份</th><th>产量</th></tr><tr><td>2026</td><td>100</td></tr></tbody></table>
      <p>2.（本题10分）请结合材料与表格回答问题。</p>
    `
    await pasteRichHtml(dialogEditor, examHtml)
    await page.getByRole('button', { name: '替换当前试卷' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.locator('#exam-title')).toHaveValue('高一语文期末测试卷')

    // Step B: 导出完整参考答案卷（含答案与解析）并校验真实 .docx 内容
    await page.getByRole('button', { name: '下载 Word 试卷' }).click()
    await page.getByText('教师参考卷（含已填的答案与解析）').click()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '立即下载 Word' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toContain('高一语文期末测试卷')
    expect(download.suggestedFilename()).toMatch(/\.docx$/)

    const exportedPath = join(tmpdir(), `e2e-exported-${Date.now()}.docx`)
    await download.saveAs(exportedPath)

    const exportedBytes = new Uint8Array(await readFile(exportedPath))
    const entries = await readZipEntries(exportedBytes)
    expect(entries.has('word/document.xml')).toBe(true)
    expect(entries.has('word/media/image1.png')).toBe(true)
    expect(entries.has('customXml/item1.xml')).toBe(true)

    const exportedXml = new TextDecoder('utf-8').decode(entries.get('word/document.xml'))
    expect(exportedXml).toContain('<w:u w:val="wave"/>')
    expect(exportedXml).toContain('<w:em w:val="dot"/>')
    expect(exportedXml).toContain('<w:drawing>')
    expect(exportedXml).toContain('<w:tbl>')
    expect(exportedXml).toContain('w:firstLineChars="200"')

    // Step C: 模拟老师浏览器缓存被彻底清空后重新打开工具
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await expect(page.locator('#exam-title')).toHaveValue('未命名试卷')

    // Step D: 重新上传刚才导出的 .docx 模板，验证 100% 无损恢复
    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('dialog').locator('input[type="file"][accept*=".docx"]').setInputFiles(exportedPath)

    await expect(page.getByRole('dialog')).toContainText('已识别：高一语文期末测试卷')
    await expect(page.getByRole('dialog')).toContainText('2 个大题')
    await expect(page.getByRole('dialog')).toContainText('2 道题')
    await expect(page.getByRole('dialog')).toContainText('1 个材料题')

    await page.getByRole('button', { name: '替换当前试卷' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    await expect(page.locator('#exam-title')).toHaveValue('高一语文期末测试卷')
    const preview = page.locator('.exam-rich-content').last()
    await expect(preview.locator('[data-emphasis="dot"]')).toHaveText('加点')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('画线语句')
    await expect(preview.locator('img')).toBeVisible()
    await expect(preview.locator('table')).toBeVisible()
    await expect(preview).toContainText('【答案】A')
    await expect(preview).toContainText('（本题10分）')

    // Step E: 模拟老师在外部 Word/WPS 中修改了导出的 .docx 正文后再导入
    const modifiedXml = exportedXml.replace('高一语文期末测试卷', 'Word外部修订后的语文卷')
    const modifiedZip = createZipBytes(
      Array.from(entries.entries()).map(([name, data]) => ({
        name,
        data: name === 'word/document.xml' ? modifiedXml : data,
      })),
    )
    const modifiedPath = join(tmpdir(), `e2e-modified-${Date.now()}.docx`)
    await writeFile(modifiedPath, modifiedZip)

    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('dialog').locator('input[type="file"][accept*=".docx"]').setInputFiles(modifiedPath)
    await expect(page.getByRole('dialog')).toContainText('已识别：Word外部修订后的语文卷')
    await page.getByRole('button', { name: '替换当前试卷' }).click()

    await expect(page.locator('#exam-title')).toHaveValue('Word外部修订后的语文卷')
    await expect(preview.locator('[data-emphasis="dot"]')).toHaveText('加点')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('画线语句')
    await expect(preview.locator('img')).toBeVisible()
    await expect(preview.locator('table')).toBeVisible()
  })

  test('4. 学生卷导出不泄露答案与解析，且重新导入学生卷正常恢复题目', async ({ page }) => {
    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('tab', { name: '粘贴试卷文字' }).click()

    const dialogEditor = page.getByRole('dialog').locator('.ProseMirror')
    await pasteRichHtml(
      dialogEditor,
      `
      <p>学生卷安全测试</p>
      <p>一、选择题（每小题5分）</p>
      <p>1.下列<span style="text-decoration: underline wavy;">画线</span>词正确的是（  ）</p>
      <p>A.正确项</p>
      <p>B.错误项</p>
      <p>【答案】A</p>
      <p>【解析】绝密解析内容</p>
    `,
    )
    await page.getByRole('button', { name: '替换当前试卷' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // 导出学生卷（不含答案）
    await page.getByRole('button', { name: '下载 Word 试卷' }).click()
    await page.getByText('学生考试卷（不含答案与解析）').click()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '立即下载 Word' }).click()
    const download = await downloadPromise
    const studentPath = join(tmpdir(), `e2e-student-${Date.now()}.docx`)
    await download.saveAs(studentPath)

    const bytes = new Uint8Array(await readFile(studentPath))
    const entries = await readZipEntries(bytes)
    const stateXml = new TextDecoder('utf-8').decode(entries.get('customXml/item1.xml'))
    expect(stateXml).not.toContain('绝密解析内容')

    // 清空缓存并重新导入学生卷
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.getByRole('button', { name: '导入旧卷' }).click()
    await page.getByRole('dialog').locator('input[type="file"][accept*=".docx"]').setInputFiles(studentPath)
    await page.getByRole('button', { name: '替换当前试卷' }).click()

    const preview = page.locator('.exam-rich-content').last()
    await expect(preview).toContainText('学生卷安全测试')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('画线')
    await expect(preview).not.toContainText('绝密解析内容')
    await expect(preview).not.toContainText('【答案】')
  })

  test('5. 粘贴识题：粘贴单个无题号富文本题目自动识别并替换初始空白题，自动展开答案与解析', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '粘贴识题' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const pasteEditor = dialog.locator('.ProseMirror')
    await pasteRichHtml(
      pasteEditor,
      `
      <p>下列对<span style="text-emphasis: dot;">加点</span>字与<span style="text-decoration: underline wavy;">波浪线语句</span>分析正确的是（  ）</p>
      <p>A.细胞呼吸只在线粒体中进行</p>
      <p>B.有氧呼吸产生大量 ATP</p>
      <p>C.无氧呼吸不释放能量</p>
      <p>D.乳酸发酵产生二氧化碳</p>
      <p>答案：B</p>
      <p>解析：有氧呼吸在线粒体和细胞质基质中进行。</p>
    `,
    )

    await expect(dialog).toContainText('已识别 1 道题')
    await expect(dialog).toContainText('选择题 · 4选项')
    await expect(dialog).toContainText('含答案')
    await expect(dialog).toContainText('含解析')

    await dialog.getByRole('button', { name: '识别并追加 1 道题' }).click()
    await expect(dialog).toBeHidden()

    // 初始空白占位题已被替换，共 1 题且保留富文本与答案解析
    await expect(page.getByText('共 1 题')).toBeVisible()
    const preview = page.locator('.exam-rich-content').last()
    await expect(preview.locator('[data-emphasis="dot"]')).toHaveText('加点')
    await expect(preview.locator('[data-underline="wave"]')).toHaveText('波浪线语句')
    await expect(preview).toContainText('B.有氧呼吸产生大量 ATP')
    await expect(preview).toContainText('【答案】B')
    await expect(preview).toContainText('【解析】有氧呼吸在线粒体和细胞质基质中进行。')
  })

  test('6. 粘贴识题：粘贴多个题目连续追加到当前大题，并支持一键撤销', async ({ page }) => {
    // 先追加第 1 批（2 道带题号选择题）
    await page.getByRole('button', { name: '粘贴识题' }).first().click()
    const dialog = page.getByRole('dialog')
    await pasteRichHtml(
      dialog.locator('.ProseMirror'),
      `
      <p>1. 下列属于金属元素的是（ ）</p>
      <p>A. 氧  B. 铁  C. 碳  D. 氮</p>
      <p>2. 水的化学式是（ ）</p>
      <p>A. H<sub>2</sub>O  B. CO<sub>2</sub>  C. O<sub>2</sub>  D. N<sub>2</sub></p>
    `,
    )
    await expect(dialog).toContainText('已识别 2 道题')
    await dialog.getByRole('button', { name: '识别并追加 2 道题' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('共 2 题')).toBeVisible()

    // 再从大题栏追加第 2 批（2 道无题号空行分隔题）
    await page.locator('[aria-label="试题聚焦编辑区"]').getByRole('button', { name: '粘贴识题' }).click()
    await pasteRichHtml(
      dialog.locator('.ProseMirror'),
      `
      <p>请简述光合作用光反应阶段的主要过程。</p>
      <p></p>
      <p>请简述光合作用暗反应阶段的主要过程。</p>
    `,
    )
    await expect(dialog).toContainText('已识别 2 道题')
    await dialog.getByRole('button', { name: '识别并追加 2 道题' }).click()
    await expect(dialog).toBeHidden()

    await expect(page.getByText('共 4 题')).toBeVisible()
    const preview = page.locator('.exam-rich-content').last()
    await expect(preview).toContainText('下列属于金属元素的是')
    await expect(preview).toContainText('请简述光合作用暗反应阶段的主要过程。')

    // 点击撤销，回退到第 1 批的 2 道题
    await page.getByRole('button', { name: '撤销' }).click()
    await expect(page.getByText('共 2 题')).toBeVisible()
    await expect(preview).not.toContainText('请简述光合作用暗反应阶段的主要过程。')
  })

  test('7. 标题设置清晰可见：带显式试卷标题/大题标题标签、点击预览标题聚焦编辑、导出弹窗支持快速核对修改', async ({
    page,
  }) => {
    await expect(page.getByText('试卷标题', { exact: true })).toBeVisible()
    await expect(page.getByText('大题标题', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '待命名' })).toBeVisible()

    // 点击右侧预览中的试卷标题，自动聚焦到顶部 #exam-title 输入框
    const previewTitle = page.locator('.exam-rich-content p[title="点击修改试卷标题"]')
    await expect(previewTitle).toHaveText('未命名试卷')
    await previewTitle.click()
    await expect(page.locator('#exam-title')).toBeFocused()

    await page.locator('#exam-title').fill('2026年秋季数学月考卷')
    await expect(page.getByRole('button', { name: '待命名' })).toBeHidden()
    await expect(previewTitle).toHaveText('2026年秋季数学月考卷')

    // 打开下载 Word 弹窗，可在弹窗内直接确认或修改标题并实时同步文件名
    await page.getByRole('button', { name: '下载 Word 试卷' }).click()
    const exportTitleInput = page.locator('#export-exam-title')
    await expect(exportTitleInput).toHaveValue('2026年秋季数学月考卷')
    await exportTitleInput.fill('2026年秋季高一数学月考卷')
    await expect(page.getByRole('dialog')).toContainText('2026年秋季高一数学月考卷.docx')
    await expect(page.locator('#exam-title')).toHaveValue('2026年秋季高一数学月考卷')
  })
})

test.describe.skip('Exam Paper Mobile Route Guard', () => {
  test('8. 手机设备访问 /tools/exam-paper 自动跳转到电脑端提示页，电脑端访问提示页自动跳回', async ({
    browser,
    page,
  }) => {
    const mobileContext = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })

    try {
      const mobilePage = await mobileContext.newPage()
      await mobilePage.goto('/tools/exam-paper')
      await expect(mobilePage).toHaveURL(/\/desktop-only\?from=(?:\/|%2F)tools(?:\/|%2F)exam-paper/)
      await expect(mobilePage.getByRole('heading', { name: '请使用电脑浏览器打开' })).toBeVisible()
      await expect(mobilePage.getByText('试卷模板生成')).toBeVisible()
      await expect(mobilePage.getByRole('button', { name: '复制链接发送到电脑' })).toBeVisible()
      await expect(mobilePage.getByRole('link', { name: '返回工具集首页' })).toBeVisible()
    } finally {
      await mobileContext.close()
    }

    // 电脑端直接打开被拦截后的提示链接，自动重定向回 /tools/exam-paper
    await page.goto('/desktop-only?from=%2Ftools%2Fexam-paper')
    await expect(page).toHaveURL(/\/tools\/exam-paper$/)
    await expect(page.locator('#exam-title')).toBeVisible()
  })
})

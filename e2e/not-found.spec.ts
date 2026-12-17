import { expect, test } from '@playwright/test'

test.describe('404 Not Found & Removed Company Tool Routes', () => {
  test('1. 已从路由移除的 /tools/exam-paper 与 /tools/answer-sheet 访问时显示 404 页面', async ({
    page,
  }) => {
    await page.goto('/tools/exam-paper')
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
    await expect(page.getByText('404 NOT FOUND')).toBeVisible()
    await expect(page.getByText('/tools/exam-paper')).toBeVisible()

    await page.goto('/tools/answer-sheet')
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
    await expect(page.getByText('/tools/answer-sheet')).toBeVisible()
  })

  test('2. 访问任意不存在路径展示 404 页面，并可通过「返回首页」回到首页', async ({ page }) => {
    await page.goto('/some/unknown/page-404')
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
    await expect(page.getByText('/some/unknown/page-404')).toBeVisible()

    await page.getByRole('link', { name: '返回首页' }).click()
    await expect(page).toHaveURL(/\/$/)
  })
})

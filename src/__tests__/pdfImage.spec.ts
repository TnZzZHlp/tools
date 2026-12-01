import { describe, expect, it } from 'vitest'
import {
  archiveEntryName,
  archiveFilename,
  dpiToScale,
  imageFilename,
  outputSize,
  parseDpi,
} from '@/lib/pdf/image'

describe('PDF 图片尺寸', () => {
  it.each([
    [72, 1],
    [150, 150 / 72],
    [300, 300 / 72],
    [600, 600 / 72],
  ])('%i DPI 按 PDF 标准点换算倍率', (dpi, scale) => expect(dpiToScale(dpi)).toBe(scale))

  it('向上取整以覆盖带小数的页面边缘', () => {
    expect(outputSize({ width: 595.28, height: 841.89 }, 150)).toEqual({
      width: 1241,
      height: 1754,
    })
  })

  it('不把浮点误差计为额外像素', () => {
    expect(outputSize({ width: 612, height: 792 }, 150)).toEqual({
      width: 1275,
      height: 1650,
    })
  })

  it.each([
    ['36', 36],
    [600, 600],
    [35, null],
    [601, null],
    ['', null],
    [150.5, null],
  ])('校验自定义 DPI %s', (value, result) => expect(parseDpi(value)).toBe(result))
})

describe('PDF 图片文件名', () => {
  it('保留中文文件名并补足页码位数', () => {
    expect(imageFilename('报告.PDF', 7, { dpi: 150, format: 'PNG', quality: 0.92 })).toBe(
      '报告-p007-150dpi.png',
    )
  })

  it('保留原页码并按格式设置 ZIP 内的文件扩展名', () => {
    expect(archiveEntryName(2, 'JPEG')).toBe('page-002.jpg')
    expect(archiveEntryName(1234, 'WebP')).toBe('page-1234.webp')
  })

  it('使用原文件名与 DPI 命名 ZIP', () => {
    expect(archiveFilename('季度.报告.pdf', 300)).toBe('季度.报告-300dpi.zip')
  })
})

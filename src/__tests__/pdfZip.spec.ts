import { describe, expect, it } from 'vitest'
import { StoreZip } from '@/lib/pdf/zip'

describe('StoreZip', () => {
  it('写入可按中央目录读取的 Store 条目及标准 CRC32', async () => {
    const zip = new StoreZip()
    const entries = [
      { name: 'page-002.png', content: '123456789', crc: 0xcbf43926 },
      { name: '空页.webp', content: '', crc: 0 },
    ]
    for (const entry of entries) await zip.add(entry.name, new Blob([entry.content]))

    const archive = zip.finish()
    expect(archive.type).toBe('application/zip')
    const bytes = await archive.arrayBuffer()
    const data = new DataView(bytes)
    const text = new TextDecoder()
    const u16 = (offset: number) => data.getUint16(offset, true)
    const u32 = (offset: number) => data.getUint32(offset, true)
    const end = bytes.byteLength - 22
    expect(u32(end)).toBe(0x06054b50)
    expect(u16(end + 10)).toBe(entries.length)
    let central = u32(end + 16)
    expect(central + u32(end + 12)).toBe(end)

    for (const entry of entries) {
      const nameLength = u16(central + 28)
      const local = u32(central + 42)
      expect(u32(central)).toBe(0x02014b50)
      expect(u16(central + 8)).toBe(0x0800)
      expect(u16(central + 10)).toBe(0)
      expect(u32(central + 16)).toBe(entry.crc)
      expect(u32(central + 20)).toBe(entry.content.length)
      expect(u32(central + 24)).toBe(entry.content.length)
      expect(text.decode(new Uint8Array(bytes, central + 46, nameLength))).toBe(entry.name)

      expect(u32(local)).toBe(0x04034b50)
      expect(u16(local + 8)).toBe(0)
      expect(u32(local + 14)).toBe(entry.crc)
      expect(text.decode(new Uint8Array(bytes, local + 30, u16(local + 26)))).toBe(entry.name)
      const contentOffset = local + 30 + u16(local + 26) + u16(local + 28)
      expect(text.decode(new Uint8Array(bytes, contentOffset, u32(local + 18)))).toBe(entry.content)
      central += 46 + nameLength + u16(central + 30) + u16(central + 32)
    }

    expect(central).toBe(end)
  })

  it('取消时不写入未完成的条目', async () => {
    const zip = new StoreZip()
    const controller = new AbortController()
    const adding = zip.add('page-001.png', new Blob(['image']), controller.signal)
    controller.abort()

    await expect(adding).rejects.toMatchObject({ name: 'AbortError' })
    expect(zip.finish().size).toBe(22)
  })
})

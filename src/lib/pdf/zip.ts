const MAX_UINT16 = 0xffff
const MAX_UINT32 = 0xffffffff
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021
const CHUNK_SIZE = 1024 * 1024

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return crc
})

function updateCrc(crc: number, bytes: Uint8Array): number {
  for (const byte of bytes) {
    crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return crc
}

async function crc32(blob: Blob, signal?: AbortSignal): Promise<number> {
  let crc = MAX_UINT32
  for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
    signal?.throwIfAborted()
    const buffer = await blob.slice(offset, offset + CHUNK_SIZE).arrayBuffer()
    crc = updateCrc(crc, new Uint8Array(buffer))
  }
  signal?.throwIfAborted()
  return (crc ^ MAX_UINT32) >>> 0
}

export class StoreZip {
  readonly #files: BlobPart[] = []
  readonly #directory: BlobPart[] = []
  #offset = 0
  #directorySize = 0

  async add(name: string, blob: Blob, signal?: AbortSignal): Promise<void> {
    const encodedName = new TextEncoder().encode(name)
    if (!encodedName.length || encodedName.length > MAX_UINT16) {
      throw new Error('ZIP 文件名长度无效。')
    }

    const crc = await crc32(blob, signal)
    const nextOffset = this.#offset + 30 + encodedName.length + blob.size
    const nextDirectorySize = this.#directorySize + 46 + encodedName.length
    if (
      this.#directory.length / 2 >= MAX_UINT16 - 1 ||
      nextOffset + nextDirectorySize + 22 >= MAX_UINT32
    ) {
      throw new Error('超出 ZIP 容量限制，请减少选中页数或降低 DPI 后分批导出。')
    }

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, UTF8_FLAG, true)
    local.setUint16(12, DOS_DATE, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, blob.size, true)
    local.setUint32(22, blob.size, true)
    local.setUint16(26, encodedName.length, true)

    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4, 24), 6)
    central.setUint32(42, this.#offset, true)

    this.#files.push(local.buffer, encodedName, blob)
    this.#directory.push(central.buffer, encodedName)
    this.#offset = nextOffset
    this.#directorySize = nextDirectorySize
  }

  finish(): Blob {
    const end = new DataView(new ArrayBuffer(22))
    const count = this.#directory.length / 2
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, count, true)
    end.setUint16(10, count, true)
    end.setUint32(12, this.#directorySize, true)
    end.setUint32(16, this.#offset, true)
    return new Blob([...this.#files, ...this.#directory, end.buffer], { type: 'application/zip' })
  }
}

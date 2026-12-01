/**
 * Minimal, dependency-free PNG writer for baked ambient occlusion.
 *
 * glTF samples occlusion from the red channel, so a single-channel 8-bit PNG
 * is sufficient. Deflate uses stored blocks: it is larger than a compressed
 * PNG but deterministic, synchronous, and available in both the browser and
 * Node tests without canvas or zlib.
 */

const PNG_SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_STORED_BLOCK = 0xffff

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1
  let b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff
  target[offset + 1] = (value >>> 16) & 0xff
  target[offset + 2] = (value >>> 8) & 0xff
  target[offset + 3] = value & 0xff
}

function concat(parts: Uint8Array[]): Uint8Array {
  let length = 0
  for (const part of parts) length += part.byteLength
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const out = new Uint8Array(4 + 4 + data.byteLength + 4)
  writeUint32(out, 0, data.byteLength)
  out.set(typeBytes, 4)
  out.set(data, 8)
  writeUint32(out, 8 + data.byteLength, crc32(concat([typeBytes, data])))
  return out
}

/** Wraps raw bytes in a zlib stream using stored (uncompressed) deflate blocks. */
export function zlibStored(raw: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = []
  let offset = 0
  do {
    const remaining = raw.byteLength - offset
    const length = Math.min(remaining, MAX_STORED_BLOCK)
    const final = offset + length >= raw.byteLength ? 1 : 0
    const block = new Uint8Array(5 + length)
    block[0] = final
    block[1] = length & 0xff
    block[2] = (length >>> 8) & 0xff
    const complement = (~length) & 0xffff
    block[3] = complement & 0xff
    block[4] = (complement >>> 8) & 0xff
    block.set(raw.subarray(offset, offset + length), 5)
    blocks.push(block)
    offset += length
  } while (offset < raw.byteLength)

  const header = Uint8Array.from([0x78, 0x01])
  const trailer = new Uint8Array(4)
  writeUint32(trailer, 0, adler32(raw))
  return concat([header, ...blocks, trailer])
}

/** Converts the red channel of a linear float RGBA lightmap to 8-bit AO. */
export function aoPixels(lightmap: Float32Array, width: number, height: number): Uint8Array {
  const count = width * height
  if (lightmap.length < count * 4) {
    throw new Error(`lightmap has ${lightmap.length} values for a ${width}x${height} image`)
  }
  const out = new Uint8Array(count)
  for (let texel = 0; texel < count; texel += 1) {
    const value = Math.min(1, Math.max(0, lightmap[texel * 4] ?? 0))
    out[texel] = Math.round(value * 255)
  }
  return out
}

/** Encodes a row-major 8-bit grayscale image as a PNG file. */
export function encodeGrayscalePng(pixels: Uint8Array, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error('PNG dimensions must be positive integers')
  }
  if (pixels.length !== width * height) {
    throw new Error(`expected ${width * height} pixels for ${width}x${height}, got ${pixels.length}`)
  }

  const ihdr = new Uint8Array(13)
  writeUint32(ihdr, 0, width)
  writeUint32(ihdr, 4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // grayscale
  ihdr[10] = 0 // deflate
  ihdr[11] = 0 // adaptive filtering
  ihdr[12] = 0 // no interlace

  const raw = new Uint8Array(height * (width + 1))
  for (let row = 0; row < height; row += 1) {
    const target = row * (width + 1)
    raw[target] = 0 // filter: none
    raw.set(pixels.subarray(row * width, (row + 1) * width), target + 1)
  }

  return concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibStored(raw)),
    chunk('IEND', new Uint8Array(0)),
  ])
}

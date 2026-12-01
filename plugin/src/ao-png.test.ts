import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { aoPixels, encodeGrayscalePng, zlibStored } from './ao-png'

function chunks(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const result: Array<{ type: string; data: Uint8Array; crc: number }> = []
  let offset = 8
  while (offset < png.byteLength) {
    const length = view.getUint32(offset)
    const type = new TextDecoder().decode(png.subarray(offset + 4, offset + 8))
    const data = png.subarray(offset + 8, offset + 8 + length)
    const crc = view.getUint32(offset + 8 + length)
    result.push({ type, data, crc })
    offset += 12 + length
  }
  return result
}

describe('aoPixels', () => {
  it('takes the red channel, clamps and rounds to bytes', () => {
    const lightmap = new Float32Array([
      -1, 0.2, 0.3, 1,
      0.5, 0.1, 0.1, 1,
      2, 0.1, 0.1, 1,
    ])
    expect(Array.from(aoPixels(lightmap, 3, 1))).toEqual([0, 128, 255])
  })

  it('rejects a lightmap that is too short', () => {
    expect(() => aoPixels(new Float32Array(3), 1, 1)).toThrow(/lightmap/)
  })
})

describe('zlibStored', () => {
  it('round-trips through Node zlib, including multiple stored blocks', () => {
    const raw = new Uint8Array(70_000)
    for (let index = 0; index < raw.length; index += 1) raw[index] = index % 251
    expect(Array.from(inflateSync(zlibStored(raw)))).toEqual(Array.from(raw))
  })
})

describe('encodeGrayscalePng', () => {
  it('writes a valid grayscale PNG with row filters and exact pixels', () => {
    const width = 3
    const height = 2
    const pixels = Uint8Array.from([0, 64, 128, 192, 224, 255])
    const png = encodeGrayscalePng(pixels, width, height)

    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const parts = chunks(png)
    expect(parts.map((part) => part.type)).toEqual(['IHDR', 'IDAT', 'IEND'])

    const ihdr = new DataView(parts[0]!.data.buffer, parts[0]!.data.byteOffset, 13)
    expect(ihdr.getUint32(0)).toBe(width)
    expect(ihdr.getUint32(4)).toBe(height)
    expect(parts[0]!.data[8]).toBe(8)
    expect(parts[0]!.data[9]).toBe(0)

    const raw = inflateSync(parts[1]!.data)
    expect(Array.from(raw)).toEqual([0, 0, 64, 128, 0, 192, 224, 255])
  })

  it('computes a CRC for every chunk', () => {
    const png = encodeGrayscalePng(Uint8Array.from([1, 2, 3, 4]), 2, 2)
    for (const part of chunks(png)) {
      const type = new TextEncoder().encode(part.type)
      const payload = new Uint8Array(type.byteLength + part.data.byteLength)
      payload.set(type)
      payload.set(part.data, type.byteLength)
      expect(part.crc).toBe(crc32(payload))
    }
  })

  it('rejects malformed dimensions and pixel counts', () => {
    expect(() => encodeGrayscalePng(new Uint8Array(1), 0, 1)).toThrow(/dimensions/)
    expect(() => encodeGrayscalePng(new Uint8Array(3), 2, 2)).toThrow(/pixels/)
  })
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

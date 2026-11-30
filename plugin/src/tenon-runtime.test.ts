import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from './tenon-source'
import { TENON_RUNTIME, TENON_RUNTIME_REVISION } from './tenon'

const runtimeDir = join(process.cwd(), 'public', 'tenon-runtime', 'three-0.180.0')

const expected: Record<string, string> = {
  'three.module.min.js': 'e2b5ee6bccd38fd6d8a2428546b83c5f2426d84b152ef82be8055556e3b40eb6',
  'three.core.min.js': '61ba0df005b05991361d040d8ff670e1aadfd0ce7aeebd1fdb0725957a8957de',
  'addons/exporters/GLTFExporter.js':
    'e7c29444454eb321b39e4c8b3062944f4fd5299a0e7483e9cb8c0594cdec829f',
  'addons/utils/BufferGeometryUtils.js':
    'fda7e946b8e0b5ab39b779206589e7a1079a22eb24efb89d7223e03fdfb1f751',
  'addons/geometries/ConvexGeometry.js':
    'f52f4c5f0cc42eaef25d7330e912693ae1d7a9b0df0a599cd35f5854e9ecb34e',
  'addons/math/ConvexHull.js':
    'd5e2e44cf567ba9df37f21c7d2c47336d20f5984ccbe50d063ad50407b32d967',
}

describe('vendored TENON runtime', () => {
  it('pins the declared version and revision', () => {
    expect(TENON_RUNTIME).toEqual({ name: 'three', version: '0.180.0' })
    expect(TENON_RUNTIME_REVISION).toBe('180')
  })

  it.each(Object.entries(expected))('has the expected hash for %s', async (name, hash) => {
    const bytes = new Uint8Array(readFileSync(join(runtimeDir, name)))
    expect(await sha256Hex(bytes)).toBe(hash)
  })

  it('reports REVISION 180', async () => {
    const three = (await import(
      /* @vite-ignore */ pathToFileURL(join(runtimeDir, 'three.module.min.js')).href
    )) as { REVISION: string }
    expect(three.REVISION).toBe(TENON_RUNTIME_REVISION)
  })
})

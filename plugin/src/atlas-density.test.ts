import { unwrapMeshes } from 'lightmap-studio'
import createXAtlas from 'xatlas-wasm'
import { describe, expect, it } from 'vitest'

/**
 * Regression for the density/padding relationship. xatlas reserves the chart
 * padding around every chart, so on a scene with many charts the padding sets
 * the atlas-size floor. The AO UI exposes both controls; this checks that the
 * library actually honours them.
 */
function eightQuads() {
  return Array.from({ length: 8 }, (_, index) => {
    const offset = index * 3
    const flip = index % 2 === 0 ? 1 : -1
    return {
      name: `quad-${index}`,
      positions: new Float32Array([
        offset, 0, 0,
        offset + 1, 0, 0,
        offset + 1, 0, 1,
        offset, 0, 1,
      ]),
      normals: new Float32Array(new Array(12).fill(0).map((_, i) => (i % 3 === 1 ? flip : 0))),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    }
  })
}

describe('atlas density and padding', () => {
  it('shrinks the atlas when density or chart padding decreases', async () => {
    const module = await createXAtlas()
    const meshes = eightQuads()
    const dense = await unwrapMeshes(meshes, { module, texelsPerUnit: 16, padding: 8 })
    const tight = await unwrapMeshes(meshes, { module, texelsPerUnit: 16, padding: 2 })
    const zero = await unwrapMeshes(meshes, { module, texelsPerUnit: 16, padding: 0 })
    const low = await unwrapMeshes(meshes, { module, texelsPerUnit: 4, padding: 2 })

    expect(tight.atlas.width).toBeLessThan(dense.atlas.width)
    expect(zero.atlas.width).toBeLessThan(tight.atlas.width)
    expect(low.atlas.width).toBeLessThan(tight.atlas.width)
    expect(zero.atlas.padding).toBe(0)
    expect(tight.atlas.padding).toBe(2)
    expect(dense.atlas.padding).toBe(8)
    expect(low.atlas.texelsPerUnit).toBe(4)
  }, 30_000)
})

/**
 * Browser-side lightmap-studio lifecycle. Kept separate from the pure document
 * model so Node tests never import the wasm loaders.
 */

import {
  createStudio,
  isAbortError,
  type MeshInput,
  type OccluderMeshInput,
  type QualityPreset,
  type Studio,
  type StudioProgress,
  type StudioResult,
} from 'lightmap-studio'
import type { AoBakeSettings } from './ao-bake'

let studio: Studio | null = null
let studioPromise: Promise<Studio> | null = null

export function getAoStudio(): Promise<Studio> {
  studioPromise ??= createStudio().then((instance) => {
    studio = instance
    return instance
  })
  return studioPromise
}

export function disposeAoStudio(): void {
  const instance = studio
  const pending = studioPromise
  studio = null
  studioPromise = null
  if (instance) {
    instance.dispose()
  } else {
    // A dispose during the async create still releases the studio once ready.
    pending?.then((created) => created.dispose()).catch(() => undefined)
  }
}

export { isAbortError }

/** Uniform white sky: AO is the sky-visibility integral with a black ambient term. */
function uniformSkyEnvironment(intensity = 1) {
  const width = 2
  const height = 2
  const data = new Float32Array(width * height * 4)
  data.fill(intensity)
  return { width, height, data }
}

export interface BakeAoOptions {
  settings: AoBakeSettings
  /** Bake-only geometry; the ground plane is the only caller today. */
  occluders?: OccluderMeshInput[]
  signal: AbortSignal
  onProgress(progress: StudioProgress): void
}

export async function bakeAo(meshes: MeshInput[], options: BakeAoOptions): Promise<StudioResult> {
  const instance = await getAoStudio()
  return instance.bake({
    meshes,
    ...(options.occluders && options.occluders.length > 0
      ? { occluders: options.occluders }
      : {}),
    lighting: {
      environment: uniformSkyEnvironment(),
      ambient: [0, 0, 0],
    },
    atlas: {
      texelsPerUnit: options.settings.texelsPerUnit,
      padding: options.settings.padding,
    },
    quality: options.settings.quality as QualityPreset,
    options: { bounces: 1 },
    signal: options.signal,
    onProgress: options.onProgress,
  })
}

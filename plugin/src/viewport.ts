/**
 * Imperative three.js island. Preact owns the UI around it; this module
 * owns the WebGL lifecycle, which must be created lazily (a notice-only
 * frame owns no GL context) and torn down completely on disposal.
 */

import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { NodeOverrides, disposeObjectResources } from './node-overrides'

export type ThemeName = 'dark' | 'light' | 'high-contrast'

const THEME_COLORS: Record<ThemeName, number> = {
  dark: 0x1e1f22,
  light: 0xf2f3f5,
  'high-contrast': 0x000000,
}

/** Ground colors keep one step of contrast against the matching clear color. */
export const GROUND_COLORS: Record<ThemeName, number> = {
  dark: 0x30333a,
  light: 0xd8dce2,
  'high-contrast': 0x1c1c1c,
}

/** The key light keeps the viewing side of the asset lit and its shadow visible. */
const KEY_DIRECTION = new THREE.Vector3(4, 8, 6).normalize()
const SHADOW_MAP_SIZE = 2048

export interface ViewportCallbacks {
  /** Called when the asset parsed but contains nothing renderable. */
  onEmpty(): void
  /** Called for loader failures that prevent any scene from appearing. */
  onLoadError(message: string): void
}

export interface Viewport {
  load(bytes: ArrayBuffer, urls: Map<string, string>): Promise<void>
  /** Frames the glTF node with this index; no-op for unknown/non-spatial nodes. */
  focusNode(index: number): void
  /** Replaces a node's children with a transient generator preview. */
  replaceNodeChildren(index: number, children: THREE.Object3D[]): boolean
  /** Restores the baked children of a node and releases the preview. */
  restoreNodeChildren(index: number): void
  /** Restores every transient child override. */
  clearNodeOverrides(): void
  setTheme(theme: ThemeName): void
  dispose(): void
}

interface SceneResources {
  scene: THREE.Scene
  environmentTarget: THREE.WebGLRenderTarget | null
  stage: PreviewStage
}

export interface PreviewStage {
  group: THREE.Group
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>
  key: THREE.DirectionalLight
  dispose(): void
}

/** Same viewing direction M1 used for the initial auto-frame. */
const FRAME_DIRECTION = new THREE.Vector3(1, 0.7, 1).normalize()

/**
 * Fits `camera` to a bounding box along `direction` and returns the box
 * center so the caller can retarget its controls. Pure framing math: the
 * only side effect is on the supplied camera.
 */
export function frameBounds(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
  direction: THREE.Vector3,
): THREE.Vector3 | null {
  if (box.isEmpty()) return null
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(size.length() / 2, 0.001)
  const distance = radius / Math.max(Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2), 0.1)
  camera.near = radius / 100
  camera.far = radius * 100
  camera.position.copy(center).add(direction.clone().normalize().multiplyScalar(distance))
  camera.updateProjectionMatrix()
  return center
}

/**
 * Collects the three.js object for each glTF node index from the loader's
 * association map. Materials and textures are ignored.
 */
export function collectNodeObjects(
  associations: Map<unknown, { nodes?: number }>,
): Map<number, THREE.Object3D> {
  const objects = new Map<number, THREE.Object3D>()
  for (const [object, reference] of associations) {
    if (reference.nodes === undefined || !(object instanceof THREE.Object3D)) continue
    if (!objects.has(reference.nodes)) objects.set(reference.nodes, object)
  }
  return objects
}

/**
 * Enables shadow casting and receiving on every mesh below `root`. GLTF
 * loader meshes default to neither, so the preview opts the whole asset in.
 */
export function enableMeshShadows(root: THREE.Object3D): void {
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
}

/**
 * Builds the preview-only stage around the asset bounds: a ground plane just
 * below the lowest point and a shadow-casting key light aimed at the center.
 * Plane size and the orthographic shadow frustum scale with the asset so both
 * tiny and large models get usable contact shadows.
 */
export function createPreviewStage(box: THREE.Box3, theme: ThemeName): PreviewStage {
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.001)

  // Large enough that the plane edge stays out of frame during normal orbit
  // views; the shadow frustum still covers only the asset and its contact area.
  const groundSize = Math.max(size.x, size.z, radius) * 50
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({
      color: GROUND_COLORS[theme],
      metalness: 0,
      roughness: 1,
    }),
  )
  ground.name = 'Preview ground'
  ground.rotation.x = -Math.PI / 2
  // A hair below the lowest point avoids coplanar z-fighting with flat bases.
  ground.position.set(center.x, box.min.y - radius * 0.002, center.z)
  ground.receiveShadow = true

  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.name = 'Preview key light'
  key.position.copy(center).addScaledVector(KEY_DIRECTION, radius * 4)
  key.target.position.copy(center)
  key.castShadow = true
  key.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE)
  key.shadow.bias = -0.0005
  key.shadow.normalBias = radius * 0.005
  const extent = radius * 2
  key.shadow.camera.left = -extent
  key.shadow.camera.right = extent
  key.shadow.camera.top = extent
  key.shadow.camera.bottom = -extent
  key.shadow.camera.near = Math.max(radius * 0.1, 0.001)
  key.shadow.camera.far = radius * 10
  key.shadow.camera.updateProjectionMatrix()

  const group = new THREE.Group()
  group.name = 'Preview stage'
  group.add(ground, key, key.target)

  return {
    group,
    ground,
    key,
    dispose() {
      ground.geometry.dispose()
      ground.material.dispose()
      key.dispose()
    },
  }
}

export function createViewport(host: HTMLElement, callbacks: ViewportCallbacks): Viewport {
  let theme: ThemeName = 'dark'
  let renderer: THREE.WebGLRenderer | null = null
  let camera: THREE.PerspectiveCamera | null = null
  let controls: OrbitControls | null = null
  let pmrem: THREE.PMREMGenerator | null = null
  let loaded: SceneResources | null = null
  let nodeObjects = new Map<number, THREE.Object3D>()
  const overrides = new NodeOverrides(disposeObjectResources)
  let resizeObserver: ResizeObserver | null = null
  let frameHandle = 0
  let disposed = false

  const requestRender = (): void => {
    if (disposed || !renderer || !camera) return
    if (frameHandle !== 0) return
    frameHandle = requestAnimationFrame(() => {
      frameHandle = 0
      if (disposed || !renderer || !camera) return
      controls?.update()
      renderer.render(loadedScene(), camera)
    })
  }

  const loadedScene = (): THREE.Scene => loaded?.scene ?? new THREE.Scene()

  const resize = (): void => {
    if (!renderer || !camera) return
    const width = Math.max(host.clientWidth, 1)
    const height = Math.max(host.clientHeight, 1)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    requestRender()
  }

  const ensureInitialized = (): void => {
    if (renderer !== null) return
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    host.appendChild(renderer.domElement)

    camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1000)
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.addEventListener('change', requestRender)

    pmrem = new THREE.PMREMGenerator(renderer)
    resizeObserver = new ResizeObserver(() => resize())
    resizeObserver.observe(host)
    resize()
    applyThemeColor()
  }

  const applyThemeColor = (): void => {
    if (!renderer) return
    const color = THEME_COLORS[theme]
    renderer.setClearColor(color, 1)
    loaded?.stage.ground.material.color.setHex(GROUND_COLORS[theme])
  }

  const disposeScene = (): void => {
    if (!loaded) return
    overrides.clear(nodeObjects)
    loaded.stage.dispose()
    disposeObjectResources(loaded.scene)
    loaded.environmentTarget?.dispose()
    loaded = null
    nodeObjects.clear()
  }

  const load = async (bytes: ArrayBuffer, urls: Map<string, string>): Promise<void> => {
    ensureInitialized()
    if (!renderer || !camera || !controls) return
    const rendererInstance = renderer
    const manager = new THREE.LoadingManager()
    manager.setURLModifier((url) => {
      const direct = urls.get(url)
      if (direct !== undefined) return direct
      try {
        const decoded = urls.get(decodeURIComponent(url))
        if (decoded !== undefined) return decoded
      } catch {
        // A malformed escape falls through to the loader unchanged.
      }
      return url
    })

    const draco = new DRACOLoader(manager)
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`)
    const ktx2 = new KTX2Loader(manager)
    ktx2.setTranscoderPath(`${import.meta.env.BASE_URL}basis/`)
    ktx2.detectSupport(rendererInstance)
    const loader = new GLTFLoader(manager)
    loader.setDRACOLoader(draco)
    loader.setKTX2Loader(ktx2)
    loader.setMeshoptDecoder(MeshoptDecoder)

    const gltf = await new Promise<GLTF>((resolve, reject) => {
      loader.parse(bytes, '', (result) => resolve(result), (error) => reject(error))
    })

    disposeScene()

    const box = new THREE.Box3().setFromObject(gltf.scene)
    if (box.isEmpty()) {
      callbacks.onEmpty()
      return
    }

    const scene = new THREE.Scene()
    scene.add(gltf.scene)
    enableMeshShadows(gltf.scene)

    const environmentTarget = pmrem ? pmrem.fromScene(new RoomEnvironment(), 0.04) : null
    if (environmentTarget) scene.environment = environmentTarget.texture
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.1))
    const stage = createPreviewStage(box, theme)
    scene.add(stage.group)

    nodeObjects = collectNodeObjects(gltf.parser.associations)
    const center = frameBounds(box, camera, FRAME_DIRECTION)
    if (center) controls.target.copy(center)
    controls.update()

    loaded = { scene, environmentTarget, stage }
    resize()
    requestRender()
  }

  const focusNode = (index: number): void => {
    if (!camera || !controls) return
    const object = nodeObjects.get(index)
    if (!object) return
    const box = new THREE.Box3().setFromObject(object)
    const center = frameBounds(box, camera, FRAME_DIRECTION)
    if (!center) return
    controls.target.copy(center)
    controls.update()
    requestRender()
  }

  const replaceNodeChildren = (index: number, children: THREE.Object3D[]): boolean => {
    const object = nodeObjects.get(index)
    if (!object) return false
    for (const child of children) enableMeshShadows(child)
    const applied = overrides.replace(index, object, children)
    if (applied) requestRender()
    return applied
  }

  const restoreNodeChildren = (index: number): void => {
    const object = nodeObjects.get(index)
    if (!object) return
    if (overrides.restore(index, object)) requestRender()
  }

  const clearNodeOverrides = (): void => {
    overrides.clear(nodeObjects)
    requestRender()
  }

  const setTheme = (next: ThemeName): void => {
    theme = next
    applyThemeColor()
    requestRender()
  }

  const dispose = (): void => {
    disposed = true
    if (frameHandle !== 0) cancelAnimationFrame(frameHandle)
    frameHandle = 0
    resizeObserver?.disconnect()
    resizeObserver = null
    controls?.dispose()
    controls = null
    disposeScene()
    pmrem?.dispose()
    pmrem = null
    if (renderer) {
      renderer.dispose()
      renderer.domElement.remove()
      renderer = null
    }
    camera = null
  }

  return {
    load,
    focusNode,
    replaceNodeChildren,
    restoreNodeChildren,
    clearNodeOverrides,
    setTheme,
    dispose,
  }
}

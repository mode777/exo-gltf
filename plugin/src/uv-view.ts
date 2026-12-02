/**
 * Canvas-based UV/texture inspector.
 *
 * It is deliberately independent of three.js: the editor swaps the 3D stage
 * for this 2D surface, and the view reads the same gltf-transform document.
 * Texture images are decoded with the browser's image decoder; formats the
 * browser cannot decode (for example KTX2) still show the UV wireframe.
 */

import type { Document } from '@gltf-transform/core'
import { buildUvDocumentModel, uvTextureLabel, type UvDocumentModel, type UvSetLayout, type UvTexture } from './uv-model'

export type UvViewTheme = 'dark' | 'light' | 'high-contrast'

export interface UvAtlasSummary {
  width: number
  height: number
  texelsPerUnit: number
  padding: number
  charts: number
  utilization: number
  uvSet: number
}

const PALETTE = [
  '#ff6b6b',
  '#ffd166',
  '#06d6a0',
  '#4cc9f0',
  '#b5179e',
  '#f72585',
  '#80ed99',
  '#ff9f1c',
  '#7aa2f7',
  '#c77dff',
  '#2ec4b6',
  '#e0aaff',
]

const MIN_ZOOM = 0.5
const MAX_ZOOM = 24
const WRAP_REPEAT = 10497

interface ViewRange {
  minU: number
  minV: number
  maxU: number
  maxV: number
  spanU: number
  spanV: number
}

interface ThemeColors {
  background: string
  panel: string
  text: string
  muted: string
  border: string
  accent: string
}

interface TextureState {
  image: HTMLImageElement | null
  width: number
  height: number
  error: string | null
}

function readTheme(host: HTMLElement): ThemeColors {
  const style = getComputedStyle(host)
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback
  return {
    background: read('--bg', '#1e1f22'),
    panel: read('--panel', '#2b2d31'),
    text: read('--text', '#e6e6e6'),
    muted: read('--muted', '#9aa0a6'),
    border: read('--border', '#3a3d42'),
    accent: read('--accent', '#7aa2f7'),
  }
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  return null
}

function imageMime(texture: UvTexture): string | null {
  if (texture.mimeType && /^image\//.test(texture.mimeType)) {
    if (/^image\/(png|jpeg|webp|gif|avif|bmp|svg\+xml)$/.test(texture.mimeType)) return texture.mimeType
    return null
  }
  return texture.bytes ? sniffImageMime(texture.bytes) : null
}

function isFinitePoint(u: number, v: number): boolean {
  return Number.isFinite(u) && Number.isFinite(v)
}

export class UvView {
  private readonly root: HTMLDivElement
  private readonly setSelect: HTMLSelectElement
  private readonly textureSelect: HTMLSelectElement
  private readonly chartsToggle: HTMLInputElement
  private readonly status: HTMLDivElement
  private readonly canvas: HTMLCanvasElement
  private readonly context: CanvasRenderingContext2D | null
  private readonly empty: HTMLDivElement
  private readonly resizeObserver: ResizeObserver | null

  private model: UvDocumentModel | null = null
  private atlas: UvAtlasSummary | null = null
  private theme: UvViewTheme = 'dark'
  private colors: ThemeColors
  private selectedSet = 0
  private selectedTexture: string | null = null
  private hasDocument = false
  private showCharts = true
  private zoom = 1
  private panX = 0
  private panY = 0
  private dragging: { x: number; y: number; panX: number; panY: number } | null = null
  private disposed = false
  private readonly textures = new Map<string, TextureState>()
  private readonly pendingTextures = new Set<string>()
  private frame = 0

  constructor(host: HTMLElement) {
    this.root = document.createElement('div')
    this.root.className = 'uv-view-panel'

    const toolbar = document.createElement('div')
    toolbar.className = 'uv-toolbar'

    const setLabel = document.createElement('label')
    setLabel.className = 'uv-field'
    setLabel.append('UV set')
    this.setSelect = document.createElement('select')
    this.setSelect.dataset.uvSet = ''
    this.setSelect.addEventListener('change', () => {
      this.selectedSet = Number(this.setSelect.value)
      this.resetView()
      this.requestDraw()
    })
    setLabel.append(this.setSelect)

    const textureLabel = document.createElement('label')
    textureLabel.className = 'uv-field'
    textureLabel.append('Texture')
    this.textureSelect = document.createElement('select')
    this.textureSelect.dataset.uvTexture = ''
    this.textureSelect.addEventListener('change', () => {
      this.selectedTexture = this.textureSelect.value || null
      this.requestDraw()
    })
    textureLabel.append(this.textureSelect)

    const chartsLabel = document.createElement('label')
    chartsLabel.className = 'uv-check'
    this.chartsToggle = document.createElement('input')
    this.chartsToggle.type = 'checkbox'
    this.chartsToggle.checked = true
    this.chartsToggle.dataset.uvCharts = ''
    this.chartsToggle.addEventListener('change', () => {
      this.showCharts = this.chartsToggle.checked
      this.requestDraw()
    })
    chartsLabel.append(this.chartsToggle, 'Charts')

    const fit = document.createElement('button')
    fit.type = 'button'
    fit.className = 'uv-fit'
    fit.dataset.uvFit = ''
    fit.textContent = 'Fit'
    fit.addEventListener('click', () => {
      this.resetView()
      this.requestDraw()
    })

    toolbar.append(setLabel, textureLabel, chartsLabel, fit)

    this.status = document.createElement('div')
    this.status.className = 'uv-status'
    this.status.dataset.uvStatus = ''

    const canvasWrap = document.createElement('div')
    canvasWrap.className = 'uv-canvas-wrap'
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'uv-canvas'
    this.canvas.dataset.uvCanvas = ''
    this.canvas.addEventListener('wheel', (event) => this.onWheel(event), { passive: false })
    this.canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event))
    this.canvas.addEventListener('pointermove', (event) => this.onPointerMove(event))
    this.canvas.addEventListener('pointerup', (event) => this.onPointerUp(event))
    this.canvas.addEventListener('pointercancel', (event) => this.onPointerUp(event))
    this.canvas.addEventListener('dblclick', () => {
      this.resetView()
      this.requestDraw()
    })
    this.empty = document.createElement('div')
    this.empty.className = 'uv-empty'
    this.empty.textContent = 'No UV layout is available for this document.'
    canvasWrap.append(this.canvas, this.empty)

    this.root.append(toolbar, this.status, canvasWrap)
    host.append(this.root)
    this.context = this.canvas.getContext('2d')
    this.colors = readTheme(host)
    this.resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.requestDraw()) : null
    this.resizeObserver?.observe(canvasWrap)
    this.render()
  }

  setTheme(theme: UvViewTheme): void {
    this.theme = theme
    this.colors = readTheme(this.root)
    this.requestDraw()
  }

  setDocument(documentModel: Document): void {
    const previousSet = this.selectedSet
    const previousTexture = this.selectedTexture
    this.model = buildUvDocumentModel(documentModel)
    this.textures.clear()
    this.pendingTextures.clear()
    this.selectedSet = this.hasDocument
      ? (this.model.sets.find((layout) => layout.uvSet === previousSet)?.uvSet ?? this.model.defaultUvSet)
      : this.model.defaultUvSet
    this.selectedTexture = this.hasDocument
      ? (this.model.textures.find((texture) => texture.id === previousTexture)?.id ??
        this.model.defaultTextureId)
      : this.model.defaultTextureId
    this.hasDocument = true
    this.syncControls()
    this.resetView()
    this.updateStatus()
    this.requestDraw()
  }

  clear(): void {
    this.model = null
    this.atlas = null
    this.textures.clear()
    this.pendingTextures.clear()
    this.selectedTexture = null
    this.hasDocument = false
    this.syncControls()
    this.updateStatus()
    this.requestDraw()
  }

  setAtlasSummary(atlas: UvAtlasSummary | null): void {
    this.atlas = atlas
    this.updateStatus()
    this.requestDraw()
  }

  /** Switches to the AO texture and its UV set, if the document has one. */
  selectAtlas(): boolean {
    if (!this.model) return false
    const aoTexture = this.model.textures.find((texture) => texture.id === this.model!.aoTextureId)
    const uvSet = this.model.aoUvSet
    if (!aoTexture || uvSet === null) return false
    if (!this.model.sets.some((layout) => layout.uvSet === uvSet)) return false
    this.selectedTexture = aoTexture.id
    this.selectedSet = uvSet
    this.showCharts = true
    this.chartsToggle.checked = true
    this.syncControls()
    this.resetView()
    this.updateStatus()
    this.requestDraw()
    return true
  }

  dispose(): void {
    this.disposed = true
    if (this.frame !== 0) cancelAnimationFrame(this.frame)
    this.frame = 0
    this.resizeObserver?.disconnect()
    for (const [id, state] of this.textures) {
      if (state.image?.src.startsWith('blob:')) URL.revokeObjectURL(state.image.src)
      this.textures.delete(id)
    }
    this.root.remove()
  }

  private syncControls(): void {
    this.setSelect.replaceChildren()
    for (const layout of this.model?.sets ?? []) {
      const option = document.createElement('option')
      option.value = String(layout.uvSet)
      option.textContent = `UV${layout.uvSet}`
      this.setSelect.append(option)
    }
    this.setSelect.value = String(this.selectedSet)
    this.setSelect.disabled = (this.model?.sets.length ?? 0) === 0

    this.textureSelect.replaceChildren()
    const none = document.createElement('option')
    none.value = ''
    none.textContent = 'None'
    this.textureSelect.append(none)
    for (const texture of this.model?.textures ?? []) {
      const option = document.createElement('option')
      option.value = texture.id
      option.textContent = uvTextureLabel(texture)
      this.textureSelect.append(option)
    }
    this.textureSelect.value = this.selectedTexture ?? ''
    this.textureSelect.disabled = (this.model?.textures.length ?? 0) === 0
  }

  private resetView(): void {
    this.zoom = 1
    this.panX = 0
    this.panY = 0
  }

  private requestDraw(): void {
    if (this.disposed || this.frame !== 0) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      if (!this.disposed) this.draw()
    })
  }

  private render(): void {
    this.updateStatus()
    this.requestDraw()
  }

  private updateStatus(): void {
    const layout = this.layout()
    const texture = this.selectedTextureInfo()
    const parts: string[] = []
    if (layout) {
      const bounds = layout.bounds
      parts.push(
        `UV${layout.uvSet} · ${layout.triangles} triangles · ${layout.islands} islands · U ${bounds.minU.toFixed(2)}–${bounds.maxU.toFixed(2)} · V ${bounds.minV.toFixed(2)}–${bounds.maxV.toFixed(2)}`,
      )
      if (layout.outsideTriangles > 0) {
        const wraps = texture && (texture.wrapS === WRAP_REPEAT || texture.wrapT === WRAP_REPEAT)
        parts.push(
          wraps
            ? `${layout.outsideTriangles} triangles use wrapped UVs`
            : `${layout.outsideTriangles} triangles outside the 0–1 tile`,
        )
      }
    }
    if (this.model && this.model.skippedPrimitives > 0) {
      parts.push(`${this.model.skippedPrimitives} primitives without UVs`)
    }
    if (texture) {
      const state = this.textureState(texture)
      if (state.error) parts.push(`${texture.name}: ${state.error}`)
      else if (state.image) parts.push(`${texture.name} · ${state.width}×${state.height}`)
      else if (!imageMime(texture)) parts.push(`${texture.name}: preview unavailable`)
      else parts.push(`${texture.name}: loading…`)
    }
    if (this.atlas) {
      parts.push(
        `Atlas ${this.atlas.width}×${this.atlas.height} · ${this.atlas.texelsPerUnit.toFixed(2)} texels/unit · padding ${this.atlas.padding} · ${this.atlas.charts} charts · ${Math.round(this.atlas.utilization * 100)}% used`,
      )
    }
    this.status.textContent = parts.join(' · ')
  }

  private layout(): UvSetLayout | null {
    if (!this.model) return null
    return this.model.sets.find((layout) => layout.uvSet === this.selectedSet) ?? this.model.sets[0] ?? null
  }

  private viewRange(layout: UvSetLayout): ViewRange {
    const minU = Math.min(0, layout.bounds.minU)
    const minV = Math.min(0, layout.bounds.minV)
    const maxU = Math.max(1, layout.bounds.maxU)
    const maxV = Math.max(1, layout.bounds.maxV)
    return {
      minU,
      minV,
      maxU,
      maxV,
      spanU: Math.max(maxU - minU, 1e-6),
      spanV: Math.max(maxV - minV, 1e-6),
    }
  }

  private selectedTextureInfo(): UvTexture | null {
    if (!this.model || !this.selectedTexture) return null
    return this.model.textures.find((texture) => texture.id === this.selectedTexture) ?? null
  }

  private textureState(texture: UvTexture): TextureState {
    let state = this.textures.get(texture.id)
    if (!state) {
      state = { image: null, width: 0, height: 0, error: null }
      this.textures.set(texture.id, state)
      void this.loadTexture(texture, state)
    }
    return state
  }

  private async loadTexture(texture: UvTexture, state: TextureState): Promise<void> {
    const mime = imageMime(texture)
    if (!texture.bytes || !mime) {
      state.error = texture.bytes ? 'unsupported image format' : 'image unavailable'
      this.updateStatus()
      this.requestDraw()
      return
    }
    if (this.pendingTextures.has(texture.id)) return
    this.pendingTextures.add(texture.id)
    const bytes = new Uint8Array(texture.bytes.byteLength)
    bytes.set(texture.bytes)
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
    const image = new Image()
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('image decode failed'))
        image.src = url
      })
      if (this.disposed) return
      state.image = image
      state.width = image.naturalWidth
      state.height = image.naturalHeight
      this.updateStatus()
      this.requestDraw()
    } catch {
      if (!this.disposed) {
        state.error = 'image decode failed'
        this.updateStatus()
        this.requestDraw()
      }
    } finally {
      URL.revokeObjectURL(url)
      this.pendingTextures.delete(texture.id)
    }
  }

  private draw(): void {
    const context = this.context
    if (!context) return
    const width = Math.max(this.canvas.clientWidth, 1)
    const height = Math.max(this.canvas.clientHeight, 1)
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    if (this.canvas.width !== Math.round(width * ratio) || this.canvas.height !== Math.round(height * ratio)) {
      this.canvas.width = Math.round(width * ratio)
      this.canvas.height = Math.round(height * ratio)
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.fillStyle = this.colors.background
    context.fillRect(0, 0, width, height)

    const layout = this.layout()
    this.empty.hidden = layout !== null
    if (!layout) return

    const texture = this.selectedTextureInfo()
    const imageState = texture ? this.textureState(texture) : null
    const range = this.viewRange(layout)
    const margin = 20
    const side = Math.max(1, Math.min(width, height) - margin * 2) * this.zoom
    const scale = side / Math.max(range.spanU, range.spanV)
    const contentWidth = range.spanU * scale
    const contentHeight = range.spanV * scale
    const originX = (width - contentWidth) / 2 + this.panX
    const originY = (height - contentHeight) / 2 + this.panY
    // Keep the UV origin at the top-left, matching glTF texture space.
    const toX = (u: number): number => originX + (u - range.minU) * scale
    const toY = (v: number): number => originY + (v - range.minV) * scale

    this.drawCheckerboard(context, originX, originY, contentWidth, contentHeight)
    if (imageState?.image && texture) {
      const repeatS = texture.wrapS === WRAP_REPEAT
      const repeatT = texture.wrapT === WRAP_REPEAT
      const firstU = repeatS ? Math.floor(range.minU - 1e-9) : 0
      const lastU = repeatS ? Math.ceil(range.maxU + 1e-9) : 1
      const firstV = repeatT ? Math.floor(range.minV - 1e-9) : 0
      const lastV = repeatT ? Math.ceil(range.maxV + 1e-9) : 1
      context.save()
      context.globalAlpha = 0.92
      context.imageSmoothingEnabled = true
      for (let tileV = firstV; tileV < lastV; tileV += 1) {
        for (let tileU = firstU; tileU < lastU; tileU += 1) {
          context.drawImage(imageState.image, toX(tileU), toY(tileV), scale, scale)
        }
      }
      context.restore()
      context.save()
      context.fillStyle = this.theme === 'light' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.32)'
      context.fillRect(originX, originY, contentWidth, contentHeight)
      context.restore()
    }

    context.save()
    context.strokeStyle = this.colors.border
    context.lineWidth = 1
    context.strokeRect(toX(0) + 0.5, toY(0) + 0.5, scale, scale)
    context.restore()

    const groups = new Map<number, { boundary: Path2D; internal: Path2D }>()
    for (const edge of layout.edges) {
      if (!isFinitePoint(edge.ax, edge.ay) || !isFinitePoint(edge.bx, edge.by)) continue
      let group = groups.get(edge.island)
      if (!group) {
        group = { boundary: new Path2D(), internal: new Path2D() }
        groups.set(edge.island, group)
      }
      const path = edge.boundary ? group.boundary : group.internal
      path.moveTo(toX(edge.ax), toY(edge.ay))
      path.lineTo(toX(edge.bx), toY(edge.by))
    }

    context.save()
    context.lineJoin = 'round'
    context.lineCap = 'round'
    for (const [island, group] of groups) {
      const color = this.colorsForIsland(island)
      context.strokeStyle = color
      if (this.showCharts) {
        context.globalAlpha = 0.3
        context.lineWidth = 0.6
        context.stroke(group.internal)
        context.globalAlpha = 0.95
        context.lineWidth = 1.4
        context.stroke(group.boundary)
      } else {
        context.globalAlpha = 0.5
        context.lineWidth = 0.6
        context.stroke(group.internal)
        context.globalAlpha = 0.95
        context.lineWidth = 1.1
        context.stroke(group.boundary)
      }
    }
    context.restore()
  }

  private drawCheckerboard(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void {
    const cell = 12
    const tile = document.createElement('canvas')
    tile.width = cell * 2
    tile.height = cell * 2
    const tileContext = tile.getContext('2d')
    if (!tileContext) return
    const dark = this.theme === 'light' ? '#e4e7eb' : '#24262a'
    const light = this.theme === 'light' ? '#f7f8fa' : '#2e3136'
    tileContext.fillStyle = dark
    tileContext.fillRect(0, 0, cell * 2, cell * 2)
    tileContext.fillStyle = light
    tileContext.fillRect(cell, 0, cell, cell)
    tileContext.fillRect(0, cell, cell, cell)
    const pattern = context.createPattern(tile, 'repeat')
    if (!pattern) return
    context.save()
    context.fillStyle = pattern
    context.fillRect(x, y, width, height)
    context.restore()
  }

  private colorsForIsland(island: number): string {
    if (!this.showCharts) return this.colors.accent
    return PALETTE[island % PALETTE.length]!
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault()
    const layout = this.layout()
    if (!layout) return
    const rect = this.canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const width = Math.max(this.canvas.clientWidth, 1)
    const height = Math.max(this.canvas.clientHeight, 1)
    const range = this.viewRange(layout)
    const base = Math.max(1, Math.min(width, height) - 40)
    const previousScale = (base * this.zoom) / Math.max(range.spanU, range.spanV)
    const previousWidth = range.spanU * previousScale
    const previousHeight = range.spanV * previousScale
    const previousOriginX = (width - previousWidth) / 2 + this.panX
    const previousOriginY = (height - previousHeight) / 2 + this.panY
    const uvX = range.minU + (x - previousOriginX) / previousScale
    const uvY = range.minV + (y - previousOriginY) / previousScale

    const previous = this.zoom
    const factor = Math.exp(-event.deltaY * 0.0015)
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor))
    if (this.zoom === previous) return

    const scale = (base * this.zoom) / Math.max(range.spanU, range.spanV)
    const contentWidth = range.spanU * scale
    const contentHeight = range.spanV * scale
    this.panX = x - (uvX - range.minU) * scale - (width - contentWidth) / 2
    this.panY = y - (uvY - range.minV) * scale - (height - contentHeight) / 2
    this.requestDraw()
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return
    this.dragging = { x: event.clientX, y: event.clientY, panX: this.panX, panY: this.panY }
    this.canvas.setPointerCapture(event.pointerId)
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.dragging) return
    this.panX = this.dragging.panX + (event.clientX - this.dragging.x)
    this.panY = this.dragging.panY + (event.clientY - this.dragging.y)
    this.requestDraw()
  }

  private onPointerUp(event: PointerEvent): void {
    if (!this.dragging) return
    this.dragging = null
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId)
  }
}

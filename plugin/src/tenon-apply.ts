/**
 * Applies a successfully previewed generator result to the parsed document.
 *
 * The generated GLB is parsed into a temporary `@gltf-transform` document and
 * its single root node is copied under the generator wrapper. The wrapper's
 * previous baked children are removed, orphaned resources are pruned, and the
 * payload's `parameters.values` are updated in the same transaction. All work
 * happens on a clone, so a failure leaves the open document untouched.
 */

import {
  Document,
  PlatformIO,
  type Extension,
  type Node,
} from '@gltf-transform/core'
import { cloneDocument, copyToDocument, prune, unpartition } from '@gltf-transform/functions'
import { SUPPORTED_EXTENSION_CLASSES } from './extensions'
import { inspectTenonGlb, type TenonOutputStats } from './tenon-output'
import {
  parseTenonPayload,
  validateDraft,
  type TenonPayload,
  type TenonScalar,
} from './tenon'
import { TENON_EXTENSION, TenonGeneratorProperty } from './tenon-extension'

export type TenonApplyErrorCode =
  | 'invalid-payload'
  | 'invalid-values'
  | 'invalid-output'
  | 'root-count'
  | 'not-a-generator'
  | 'changed'

export class TenonApplyError extends Error {
  constructor(
    readonly code: TenonApplyErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'TenonApplyError'
  }
}

/** `PlatformIO` for a self-contained GLB; the apply path never reads URIs. */
class MemoryIO extends PlatformIO {
  protected async readURI(_uri: string, _type: 'view'): Promise<Uint8Array<ArrayBuffer>>
  protected async readURI(_uri: string, _type: 'text'): Promise<string>
  protected async readURI(_uri: string, _type: 'view' | 'text'): Promise<Uint8Array | string> {
    throw new Error('The generated output must be self-contained.')
  }

  protected resolve(_base: string, path: string): string {
    return path
  }

  protected dirname(): string {
    return ''
  }
}

export interface TenonApplyInput {
  document: Document
  /** Index into `document.getRoot().listNodes()`. */
  nodeIndex: number
  payload: TenonPayload
  /** Values of the last successful preview. */
  values: Readonly<Record<string, TenonScalar>>
  /** Validated GLB returned by the sandbox. */
  glb: ArrayBuffer
}

export interface TenonApplyOutcome {
  /** A clone containing the generated subtree and updated payload. */
  document: Document
  /** The wrapper's index in `document.getRoot().listNodes()` after the apply. */
  nodeIndex: number
  /** Values written to `parameters.values`. */
  values: Record<string, TenonScalar>
  stats: TenonOutputStats
}

function payloadKey(payload: unknown): string {
  return JSON.stringify(payload)
}

function clonePayload<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * Writes `values` and the generated subtree into a clone of `input.document`.
 * Throws `TenonApplyError` before returning when anything is inconsistent.
 */
export async function applyTenonOutput(input: TenonApplyInput): Promise<TenonApplyOutcome> {
  const parsed = parseTenonPayload(input.payload)
  if (!parsed.payload || parsed.status !== 'valid') {
    throw new TenonApplyError(
      'invalid-payload',
      'Only a valid TENON_generator payload can be applied.',
    )
  }
  const values = { ...input.values }
  const issues = validateDraft(parsed.payload, values)
  if (issues.length > 0) {
    throw new TenonApplyError(
      'invalid-values',
      `The preview values are not valid: ${issues.map((issue) => `${issue.path} ${issue.message}`).join(' ')}`,
    )
  }

  const inspection = inspectTenonGlb(input.glb)
  if (!inspection.ok) {
    throw new TenonApplyError('invalid-output', inspection.message)
  }

  const source = await new MemoryIO()
    .registerExtensions(SUPPORTED_EXTENSION_CLASSES)
    .readBinary(new Uint8Array(input.glb))
  const sourceRoot = source.getRoot()
  const scene = sourceRoot.getDefaultScene() ?? sourceRoot.listScenes()[0]
  if (!scene) {
    throw new TenonApplyError('invalid-output', 'The generated output has no scene.')
  }
  const sceneRoots = scene.listChildren()
  if (sceneRoots.length !== 1) {
    throw new TenonApplyError(
      'root-count',
      `The generated scene has ${sceneRoots.length} root objects; exactly one is required.`,
    )
  }
  const sourceNode = sceneRoots[0]!

  const target = cloneDocument(input.document)
  const wrapper = target.getRoot().listNodes()[input.nodeIndex]
  if (!wrapper) {
    throw new TenonApplyError('not-a-generator', 'The generator node is no longer in the document.')
  }
  const property = wrapper.getExtension<TenonGeneratorProperty>(TENON_EXTENSION)
  if (!property) {
    throw new TenonApplyError('not-a-generator', 'The selected node no longer carries a generator payload.')
  }
  if (payloadKey(property.getPayload()) !== payloadKey(input.payload)) {
    throw new TenonApplyError(
      'changed',
      'The generator payload changed while the preview was running. Rebuild the preview and apply again.',
    )
  }

  // Extensions used by the generated output must exist on the target before
  // its properties can be copied over.
  for (const extension of sourceRoot.listExtensionsUsed()) {
    const targetExtension = target.createExtension(
      extension.constructor as new (document: Document) => Extension,
    )
    if (extension.isRequired()) targetExtension.setRequired(true)
  }

  const copyMap = copyToDocument(target, source, [sourceNode])
  const copiedRoot = copyMap.get(sourceNode)
  if (!copiedRoot || copiedRoot.propertyType !== 'Node') {
    throw new TenonApplyError('invalid-output', 'The generated root node could not be copied.')
  }

  // The wrapper keeps its own name, transform, extras and payload; only its
  // baked children are replaced.
  for (const child of wrapper.listChildren()) child.dispose()
  wrapper.addChild(copiedRoot as Node)

  const nextPayload = clonePayload(parsed.payload) as TenonPayload
  nextPayload.parameters = { ...nextPayload.parameters, values }
  property.setPayload(nextPayload)

  await target.transform(prune({ keepAttributes: true, keepLeaves: true }))
  if (target.getRoot().listBuffers().length === 0) target.createBuffer('Generator buffer')
  await target.transform(unpartition())

  const nodeIndex = target.getRoot().listNodes().indexOf(wrapper)
  if (nodeIndex === -1) {
    throw new TenonApplyError('not-a-generator', 'The generator node was lost during apply.')
  }

  return { document: target, nodeIndex, values, stats: inspection.stats }
}

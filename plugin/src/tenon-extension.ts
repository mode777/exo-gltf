/**
 * `TENON_generator` document extension.
 *
 * The draft extension carries an arbitrary JSON payload on a node. A typed
 * property graph would discard unknown optional fields (and make a malformed
 * payload impossible to round-trip), so the extension stores a deep clone of
 * the raw payload and writes it back verbatim. Validation lives in
 * `tenon-payload.ts` and never mutates the stored object.
 */

import {
  Extension,
  ExtensionProperty,
  PropertyType,
  type Document,
  type Node,
  type ReaderContext,
  type WriterContext,
} from '@gltf-transform/core'

export const TENON_EXTENSION = 'TENON_generator'

export interface TenonExtensionAttributes {
  name: string
  extras: Record<string, unknown>
  payload: unknown
}

function clonePayload<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * One node-attached payload. The property type name is internal; consumers
 * use `getTenonPayload()`.
 */
export class TenonGeneratorProperty extends ExtensionProperty<TenonExtensionAttributes> {
  static EXTENSION_NAME = TENON_EXTENSION

  get extensionName(): string {
    return TENON_EXTENSION
  }

  get propertyType(): string {
    return 'TenonGenerator'
  }

  get parentTypes(): string[] {
    return [PropertyType.NODE]
  }

  protected init(): void {
    // The getters above are the source of truth; no per-instance setup needed.
  }

  protected getDefaults(): TenonExtensionAttributes {
    return { ...(super.getDefaults() as TenonExtensionAttributes), payload: {} }
  }

  getPayload(): unknown {
    return (this as unknown as { get(key: string): unknown }).get('payload')
  }

  setPayload(payload: unknown): this {
    ;(this as unknown as { set(key: string, value: unknown): void }).set(
      'payload',
      clonePayload(payload),
    )
    return this
  }
}

export class TenonGeneratorExtension extends Extension {
  static EXTENSION_NAME = TENON_EXTENSION
  readonly extensionName = TENON_EXTENSION

  createGenerator(): TenonGeneratorProperty {
    return new TenonGeneratorProperty(this.document.getGraph())
  }

  /** TENON_generator is optional by contract; never write it as required. */
  isRequired(): boolean {
    return false
  }

  read(context: ReaderContext): this {
    this.setRequired(false)
    const nodes = context.jsonDoc.json.nodes ?? []
    nodes.forEach((nodeDef, index) => {
      const extensions = nodeDef.extensions
      if (!extensions || typeof extensions !== 'object') return
      if (!Object.prototype.hasOwnProperty.call(extensions, TENON_EXTENSION)) return
      const node = context.nodes[index]
      if (!node) return
      node.setExtension(TENON_EXTENSION, this.createGenerator().setPayload(extensions[TENON_EXTENSION]))
    })
    return this
  }

  write(context: WriterContext): this {
    const nodes = context.jsonDoc.json.nodes ?? []
    this.document.getRoot().listNodes().forEach((node) => {
      const property = node.getExtension<TenonGeneratorProperty>(TENON_EXTENSION)
      if (!property) return
      const index = context.nodeIndexMap.get(node)
      if (index === undefined) return
      const nodeDef = nodes[index]
      if (!nodeDef) return
      const extensions =
        nodeDef.extensions && typeof nodeDef.extensions === 'object' ? nodeDef.extensions : {}
      nodeDef.extensions = {
        ...extensions,
        [TENON_EXTENSION]: clonePayload(property.getPayload()),
      }
    })
    return this
  }
}

/** Returns the raw payload attached to a node, or null when there is none. */
export function getTenonPayload(node: Node): unknown {
  const property = node.getExtension<TenonGeneratorProperty>(TENON_EXTENSION)
  return property ? property.getPayload() : null
}

/** Test/fixture helper: attaches a payload without going through JSON I/O. */
export function attachTenonPayload(
  document: Document,
  node: Node,
  payload: unknown,
): TenonGeneratorProperty {
  const extension = document.createExtension(TenonGeneratorExtension)
  const property = extension.createGenerator().setPayload(payload)
  node.setExtension(TENON_EXTENSION, property)
  return property
}

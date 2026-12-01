/**
 * Generator instances discovered on a parsed document.
 *
 * This is the bridge between the raw TENON payload and the explorer/panel:
 * it keeps the node, its stable index, a display title and the validation
 * result. Nothing here executes or edits anything.
 */

import type { Document, Node } from '@gltf-transform/core'
import { TENON_EXTENSION, TenonGeneratorProperty } from './tenon-extension'
import {
  parseTenonPayload,
  type TenonIssue,
  type TenonPayload,
  type TenonStatus,
} from './tenon'

export type TenonSourceKind = 'inline' | 'url' | 'none'

export type GeneratorInstanceView = Omit<GeneratorInstance, 'node'>

export interface GeneratorInstance {
  node: Node
  nodeIndex: number
  nodeName: string
  title: string
  assetId?: string
  payload: TenonPayload | null
  status: TenonStatus
  issues: TenonIssue[]
  parameterCount: number
  sourceKind: TenonSourceKind
  runtime: string
  licenseName?: string
  provenanceUrl?: string
}

function displayNodeName(node: Node, index: number): string {
  const name = node.getName().trim()
  return name.length > 0 ? name : `Node ${index}`
}

function displayTitle(payload: TenonPayload | null, nodeName: string, index: number): string {
  const title = payload?.provenance?.title?.trim()
  if (title && title.length > 0) return title
  if (nodeName.trim().length > 0 && !nodeName.startsWith('Node ')) return nodeName
  return `Generator ${index}`
}

/** Returns one instance per node carrying a TENON payload, in node order. */
export function collectGenerators(document: Document): GeneratorInstance[] {
  const instances: GeneratorInstance[] = []
  document.getRoot().listNodes().forEach((node, nodeIndex) => {
    const property = node.getExtension<TenonGeneratorProperty>(TENON_EXTENSION)
    if (!property) return
    const parsed = parseTenonPayload(property.getPayload())
    const payload = parsed.payload
    const generator = payload?.generator
    const provenance = payload?.provenance
    const nodeName = displayNodeName(node, nodeIndex)
    const sourceKind: TenonSourceKind =
      typeof generator?.source === 'string'
        ? 'inline'
        : typeof generator?.url === 'string'
          ? 'url'
          : 'none'
    instances.push({
      node,
      nodeIndex,
      nodeName,
      title: displayTitle(payload, nodeName, nodeIndex),
      ...(provenance?.assetId ? { assetId: provenance.assetId } : {}),
      payload,
      status: parsed.status,
      issues: parsed.issues,
      parameterCount: payload?.parameters?.schema?.length ?? 0,
      sourceKind,
      runtime: generator?.runtime
        ? `${generator.runtime.name} ${generator.runtime.version}`
        : 'unknown',
      ...(generator?.license?.name ? { licenseName: generator.license.name } : {}),
      ...(provenance?.url ? { provenanceUrl: provenance.url } : {}),
    })
  })
  return instances
}

export function generatorForNode<T extends GeneratorInstanceView>(
  generators: readonly T[],
  nodeIndex: number,
): T | null {
  return generators.find((generator) => generator.nodeIndex === nodeIndex) ?? null
}

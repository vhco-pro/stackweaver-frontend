// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import ELK, { type ElkExtendedEdge, type ElkNode } from 'elkjs/lib/elk-api.js';
import workerURL from 'elkjs/lib/elk-worker.min.js?url';
import type { DiagramEdge, DiagramGraph, DiagramNode } from '@/api/workspaceDiagram';

export const cardWidth = 188;
export const cardHeight = 62;

type Point = { x: number; y: number };

export interface PositionedNode extends Point {
  node: DiagramNode;
  width: number;
  height: number;
  depth: number;
  container: boolean;
}

export interface PositionedEdge {
  edge: DiagramEdge;
  id: string;
  path: string;
}

export interface DiagramLayout {
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
}

function graphInput(graph: DiagramGraph): ElkNode {
  const boxes = new Map<string, ElkNode>(graph.nodes.map(node => [node.id, { id: node.id, width: cardWidth, height: cardHeight }]));
  const root: ElkNode = {
    id: 'workspace',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.spacing.nodeNode': '28',
      'elk.layered.spacing.nodeNodeBetweenLayers': '65',
      'elk.padding': '[top=26,left=28,bottom=26,right=28]',
    },
    children: [],
    edges: graph.edges.map((edge, index) => ({ id: String(index), sources: [edge.source], targets: [edge.target] })),
  };
  for (const node of graph.nodes) {
    const box = boxes.get(node.id)!;
    const container = (node.parent && boxes.get(node.parent)) || root;
    container.children ??= [];
    container.children.push(box);
    if (container !== root) {
      container.layoutOptions = { 'elk.padding': '[top=72,left=26,bottom=25,right=26]' };
    }
  }
  return root;
}

function bendPath(points: Point[], offset: Point, lane: number) {
  return points.map((point, index) => {
    const end = index === 0 || index === points.length - 1;
    return (index === 0 ? 'M ' : 'L ') + (point.x + offset.x) + ' ' + (point.y + offset.y + (end ? lane : 0));
  }).join(' ');
}

export function projectLayout(root: ElkNode, graph: DiagramGraph): DiagramLayout {
  const nodes: PositionedNode[] = [];
  const paths = new Map<string, string>();
  const origins = new Map<string, Point>();
  // Links are placed once every container's position is known.
  const routes: { edge: ElkExtendedEdge & { container?: string }; listedOn: string }[] = [];
  const records = new Map(graph.nodes.map(node => [node.id, node]));
  function visit(box: ElkNode, origin: Point, depth: number) {
    const offset = { x: origin.x + (box.x ?? 0), y: origin.y + (box.y ?? 0) };
    const node = records.get(box.id);
    if (node) {
      nodes.push({ node, ...offset, depth, width: box.width ?? cardWidth, height: box.height ?? cardHeight, container: !!box.children?.length });
    }
    for (const child of box.children ?? []) visit(child, offset, depth + 1);
    origins.set(box.id, offset);
    for (const edge of box.edges ?? []) routes.push({ edge, listedOn: box.id });
  }
  visit(root, {x: 0, y: 0}, 0);
  for (const { edge, listedOn } of routes) {
    // ELK measures a link from its container, not from the node that lists it.
    const offset = origins.get(edge.container ?? listedOn) ?? { x: 0, y: 0 };
    const lane = graph.edges[Number(edge.id)]?.kind === 'reference' ? -3 : 3;
    const path = (edge.sections ?? []).map(section => bendPath(
      [section.startPoint, ...(section.bendPoints ?? []), section.endPoint], offset, lane,
    )).join(' ');
    if (path) paths.set(edge.id, path);
  }

  const positions = new Map(nodes.map(node => [node.node.id, node]));
  const edges = graph.edges.flatMap((edge, index) => {
    const id = String(index);
    const routed = paths.get(id);
    if (routed) return [{ edge, id, path: routed }];
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) return [];
    const startX = source.x + Math.min(source.width, cardWidth);
    const endX = target.x;
    const startY = source.y + cardHeight / 2;
    const endY = target.y + cardHeight / 2;
    const offset = (endX - startX) / 2;
    return [{ edge, id, path: `M ${startX} ${startY} C ${startX + offset} ${startY} ${endX - offset} ${endY} ${endX} ${endY}` }];
  });
  return { width: root.width ?? 0, height: root.height ?? 0, nodes, edges };
}

export function startLayout(graph: DiagramGraph) {
  const worker = new Worker(workerURL);
  const elk = new ELK({ workerFactory: () => worker });
  return {
    result: elk.layout(graphInput(graph)).then(result => projectLayout(result, graph)),
    stop: () => worker.terminate(),
  };
}

export function relationshipPath(nodes: DiagramNode[], edges: DiagramEdge[], selected: string[]) {
  const visible = new Set(selected);
  const relations = new Set<DiagramEdge>();
  for (const side of ['source', 'target'] as const) {
    const visited = new Set(selected);
    const pending = [...selected];
    const byID = new Map<string, DiagramEdge[]>();
    for (const edge of edges) {
      const items = byID.get(edge[side]) ?? [];
      if (items.length === 0) byID.set(edge[side], items);
      items.push(edge);
    }
    while (pending.length) {
      const id = pending.pop()!;
      for (const edge of byID.get(id) ?? []) {
        relations.add(edge);
        const next = side === 'source' ? edge.target : edge.source;
        visible.add(next);
        if (!visited.has(next)) {
          visited.add(next);
          pending.push(next);
        }
      }
    }
  }
  const parents = new Map(nodes.map(node => [node.id, node.parent]));
  for (const id of visible) {
    let parent = parents.get(id);
    while (parent && !visible.has(parent)) {
      visible.add(parent);
      parent = parents.get(parent);
    }
  }
  return { visible, relations };
}

// Preserve each recorded relationship in the graph and inspector. For the
// default drawing hide ordering links already represented by a longer path.
export function removeRedundantOrdering(edges: DiagramEdge[]) {
  if (edges.length > 1500) return edges;
  const outgoing = new Map<string, DiagramEdge[]>();
  for (const edge of edges) {
    if (edge.kind !== 'ordering') continue;
    const entries = outgoing.get(edge.source) ?? [];
    entries.push(edge);
    outgoing.set(edge.source, entries);
  }
  return edges.filter(edge => {
    if (edge.kind !== 'ordering') return true;
    const visited = new Set([edge.source]);
    const stack = (outgoing.get(edge.source) ?? []).filter(other => other !== edge).map(other => other.target);
    while (stack.length) {
      const current = stack.pop()!;
      if (current === edge.target) return false;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const next of outgoing.get(current) ?? []) stack.push(next.target);
    }
    return true;
  });
}

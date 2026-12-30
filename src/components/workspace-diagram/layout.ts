// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { ElkExtendedEdge, ElkNode, LayoutOptions } from 'elkjs/lib/elk-api.js';
import type { DiagramEdge, DiagramNode } from '@/api/workspaceDiagram';
import { resourceName } from './drawing';

export const titleHeight = 42;
const cardHeight = 54;
const moduleLine = 14;

type Point = { x: number; y: number };

export interface DrawnGraph {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface PositionedNode extends Point {
  node: DiagramNode;
  width: number;
  height: number;
  depth: number;
  /** A network, subnet or group: a box with a title bar, also when nothing lies in it. */
  box: boolean;
  /** The module, when the box around the card does not already show it. */
  module?: string;
}

export interface PositionedEdge {
  edge: DiagramEdge;
  id: string;
  points: Point[];
  path: string;
}

export interface DiagramLayout {
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
}

const spacing: LayoutOptions = {
  'elk.spacing.nodeNode': '26',
  'elk.spacing.edgeNode': '16',
  'elk.spacing.edgeEdge': '14',
  'elk.layered.spacing.nodeNodeBetweenLayers': '36',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '13',
};

/**
 * Where a type stands from left to right: who may enter, what traffic enters by, what serves it and
 * where data is kept. Only the order of the picture; an arrow keeps its own direction.
 */
function column(node: DiagramNode) {
  if (isFirewall(node)) return 0;
  if (/internet_gateway|cloudfront|route53_zone|public_ip$/.test(node.type)) return 1;
  if (/_role$|kms_key/.test(node.type)) return 5;
  if (/db_instance|rds_cluster|elasticache|dynamodb|sql_|_database|managed_disk|storage_account|s3_bucket$|storage_bucket$/.test(node.type)) return 4;
  return /subnet_group$/.test(node.type) ? 3 : 2;
}

const isFirewall = (node: DiagramNode) => /security_group$|security_list$/.test(node.type);

function shownModule(node: DiagramNode, records: Map<string, DiagramNode>) {
  return node.module && node.module !== (node.parent && records.get(node.parent)?.module) ? node.module : undefined;
}

// Text is measured before it is drawn, so by its length. Longer names end in an ellipsis.
function textWidth(node: DiagramNode, module: string | undefined, box: boolean) {
  const name = resourceName(node).length * 8.3;
  const label = node.label.length * 7.4;
  const words = box ? name + label + 10 : Math.max(name, label);
  const count = node.instances.length > 1 ? 34 : 0;
  return Math.ceil(Math.min(box ? 420 : 280, Math.max(box ? 150 : 140, 66 + count + Math.max(words, (module?.length ?? 0) * 5.9))));
}

function cardSize(node: DiagramNode, records: Map<string, DiagramNode>) {
  const module = shownModule(node, records);
  const height = (node.group ? titleHeight : cardHeight) + (module ? moduleLine : 0);
  return { width: textWidth(node, module, !!node.group), height };
}

/** Cards outside every box and without a line. They stand in rows below the rest. */
function looseCards(graph: DrawnGraph) {
  const tied = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]));
  for (const node of graph.nodes) if (node.parent) tied.add(node.id).add(node.parent);
  return graph.nodes.filter(node => !tied.has(node.id))
    .sort((a, b) => (a.module ?? '').localeCompare(b.module ?? '') || a.id.localeCompare(b.id));
}

export function graphInput(graph: DrawnGraph): ElkNode {
  const records = new Map(graph.nodes.map(node => [node.id, node]));
  const loose = new Set(looseCards(graph));
  const placed = graph.nodes.filter(node => !loose.has(node));
  const boxes = new Map<string, ElkNode>(placed.map(node => [node.id, { id: node.id, ...cardSize(node, records) }]));
  const root: ElkNode = {
    id: 'workspace',
    layoutOptions: {
      ...spacing,
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]',
    },
    children: [],
    edges: graph.edges.map((edge, index) => {
      const ends = [edge.source, edge.target];
      if (leftToRight(edge, records)) ends.reverse();
      return { id: String(index), sources: [ends[0]], targets: [ends[1]] };
    }),
  };
  for (const node of placed) {
    const box = boxes.get(node.id)!;
    const container = (node.parent && boxes.get(node.parent)) || root;
    container.children ??= [];
    container.children.push(box);
    if (container !== root) {
      container.layoutOptions ??= {
        ...spacing,
        'elk.padding': `[top=${container.height! + 18},left=20,bottom=20,right=20]`,
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${container.width},${container.height})`,
      };
    }
  }
  return root;
}

/** Whether a line is laid out from its arrowhead back, so that the picture reads in the usual order. */
function leftToRight(edge: DiagramEdge, records: Map<string, DiagramNode>) {
  const source = records.get(edge.source), target = records.get(edge.target);
  if (!source || !target) return false;
  // Security groups follow the traffic they admit: the one a rule names stands first.
  return column(source) > column(target) || (isFirewall(source) && isFirewall(target));
}

export function projectLayout(root: ElkNode, graph: DrawnGraph): DiagramLayout {
  const nodes: PositionedNode[] = [];
  const origins = new Map<string, Point>();
  // Links are placed once every container's position is known.
  const routes: { edge: ElkExtendedEdge & { container?: string }; listedOn: string }[] = [];
  const records = new Map(graph.nodes.map(node => [node.id, node]));
  function visit(box: ElkNode, origin: Point, depth: number) {
    const offset = { x: origin.x + (box.x ?? 0), y: origin.y + (box.y ?? 0) };
    const node = records.get(box.id);
    if (node) {
      nodes.push({ node, ...offset, depth, width: box.width ?? 0, height: box.height ?? 0, box: !!node.group, module: shownModule(node, records) });
    }
    for (const child of box.children ?? []) visit(child, offset, depth + 1);
    origins.set(box.id, offset);
    for (const edge of box.edges ?? []) routes.push({ edge, listedOn: box.id });
  }
  visit(root, { x: 0, y: 0 }, 0);

  const edges: PositionedEdge[] = [];
  for (const { edge: route, listedOn } of routes) {
    const edge = graph.edges[Number(route.id)];
    const section = route.sections?.[0];
    if (!edge || !section) continue;
    // ELK measures a link from its container, not from the node that lists it.
    const offset = origins.get(route.container ?? listedOn) ?? { x: 0, y: 0 };
    const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
      .map(point => ({ x: point.x + offset.x, y: point.y + offset.y }));
    if (leftToRight(edge, records)) points.reverse();
    edges.push({ edge, id: route.id, points, path: 'M ' + points.map(point => `${point.x} ${point.y}`).join(' L ') });
  }
  const loose = looseCards(graph);
  const connected = graph.nodes.length > loose.length;
  const gap = 20, edge = 24;
  let width = connected ? root.width ?? 0 : 0;
  // About as wide as the page when there is nothing else to line up with.
  const limit = Math.max(width, 1000) - edge;
  let x = edge, y = connected ? root.height ?? 0 : edge, row = 0;
  for (const node of loose) {
    const size = cardSize(node, records);
    if (x > edge && x + size.width > limit) {
      x = edge;
      y += row + gap;
      row = 0;
    }
    nodes.push({ node, x, y, ...size, depth: 1, box: !!node.group, module: shownModule(node, records) });
    x += size.width + gap;
    row = Math.max(row, size.height);
    width = Math.max(width, x - gap + edge);
  }
  return { width, height: loose.length ? y + row + edge : root.height ?? 0, nodes, edges };
}

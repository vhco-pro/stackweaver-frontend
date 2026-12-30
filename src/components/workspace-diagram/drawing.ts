// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { DiagramEdge, DiagramGraph, DiagramNode } from '@/api/workspaceDiagram';

/** What the page draws of a graph: every node here is a card or a box, every edge a line. */
export interface Drawing {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** The card that stands for a node, also for a node that is folded into another one. */
  cardOf: Map<string, string>;
  /** How many instances are folded into another card, and how many lookups are left out. */
  folded: number;
  lookups: number;
}

/** The name of a resource with its instance key, or the plain name for a card of several instances. */
export function resourceName(node: DiagramNode) {
  if (node.instances.length !== 1) return node.name;
  const base = (node.module ? node.module + '.' : '') + (node.mode === 'data' ? 'data.' : '') + node.type + '.' + node.name;
  return node.name + (node.instances[0].startsWith(base) ? node.instances[0].slice(base.length) : '');
}

const pair = (edge: DiagramEdge) => JSON.stringify([edge.source, edge.target]);

/**
 * Applies the view the API describes. By default a part, such as a rule or an association, is shown in
 * the card of its resource, where its lines start or end, and lookups and implied links are left out.
 * With `everything` each resource is a card of its own. Lookups are drawn when there is nothing else.
 */
export function drawGraph(graph: DiagramGraph, everything: boolean): Drawing {
  const records = new Map(graph.nodes.map(node => [node.id, node]));
  const showLookups = everything || graph.nodes.every(node => node.lookup);
  const cardOf = new Map(graph.nodes.map(node => [node.id, everything ? node.id : node.partOf ?? node.id]));
  const nodes = graph.nodes.filter(node => cardOf.get(node.id) === node.id && (showLookups || !node.lookup));
  const drawn = new Set(nodes.map(node => node.id));
  const edges = new Map<string, DiagramEdge>();
  for (const edge of graph.edges) {
    if (edge.implied && !everything) continue;
    const line = { ...edge, source: cardOf.get(edge.source) ?? edge.source, target: cardOf.get(edge.target) ?? edge.target };
    if (line.source === line.target || !drawn.has(line.source) || !drawn.has(line.target)) continue;
    // The box around a card already says where it is.
    if (contains(records, line.source, line.target) || contains(records, line.target, line.source)) continue;
    const known = edges.get(pair(line));
    if (!known || (known.kind === 'ordering' && line.kind === 'reference')) edges.set(pair(line), line);
  }
  const count = (some: DiagramNode[]) => some.reduce((sum, node) => sum + node.instances.length, 0);
  return {
    nodes,
    edges: [...edges.values()],
    cardOf,
    folded: count(graph.nodes.filter(node => cardOf.get(node.id) !== node.id)),
    lookups: showLookups ? 0 : count(graph.nodes.filter(node => node.lookup)),
  };
}

function contains(records: Map<string, DiagramNode>, box: string, id: string) {
  for (let parent = records.get(id)?.parent; parent; parent = records.get(parent)?.parent) {
    if (parent === box) return true;
  }
  return false;
}

type Link = Pick<DiagramEdge, 'source' | 'target'>;
const line = (source: string, target: string) => JSON.stringify([source, target]);

/** What a set of nodes leads to over the links, themselves included, and the links on the way. */
function follow(links: Link[], from: string[], forward: boolean) {
  const bySource = new Map<string, Link[]>();
  for (const link of links) {
    const start = forward ? link.source : link.target;
    const known = bySource.get(start);
    if (known) known.push(link); else bySource.set(start, [link]);
  }
  const reached = new Set(from);
  const passed: Link[] = [];
  for (const id of reached) {
    for (const link of bySource.get(id) ?? []) {
      passed.push(link);
      reached.add(forward ? link.target : link.source);
    }
  }
  return { reached, passed };
}

/**
 * The cards and lines of everything the selected instances use, directly or not, and of everything
 * that uses them. A folded part passes its links on to every instance of the card it is in.
 */
export function selectionPath(nodes: DiagramNode[], cardOf: Map<string, string>, links: Link[], selected: string[]) {
  const visible = new Set<string>();
  const relations = new Set<string>();
  if (!selected.length) return { visible, relations };
  const records = new Map(nodes.map(node => [node.id, node]));
  const nodeOf = new Map(nodes.flatMap(node => node.instances.map(instance => [instance, node.id] as const)));
  const cards = new Map<string, string>();
  const card = (point: string) => {
    const id = nodeOf.get(point) ?? '';
    return cards.get(point) ?? cardOf.get(id) ?? id;
  };
  const steps: Link[] = [];
  // One point stands for all links into the parts of a card and one for all links out of them, so that
  // no pair of instances is ever written out.
  const through = (instance: string, side: 'in' | 'out') => {
    const id = nodeOf.get(instance) ?? '';
    const whole = cardOf.get(id) ?? id;
    if (whole === id) return instance;
    const point = side + ' ' + whole;
    if (!cards.has(point)) {
      cards.set(point, whole);
      for (const member of records.get(whole)?.instances ?? []) {
        steps.push(side === 'in' ? { source: point, target: member } : { source: member, target: point });
      }
    }
    return point;
  };
  for (const link of links) steps.push({ source: through(link.source, 'out'), target: through(link.target, 'in') });
  const from = selected.flatMap(instance => {
    const id = nodeOf.get(instance) ?? '';
    const whole = cardOf.get(id) ?? id;
    return whole === id ? [instance] : records.get(whole)?.instances ?? [];
  });
  for (const forward of [true, false]) {
    const { reached, passed } = follow(steps, from, forward);
    for (const point of reached) visible.add(card(point));
    for (const link of passed) if (card(link.source) !== card(link.target)) relations.add(line(card(link.source), card(link.target)));
  }
  for (const id of visible) {
    const parent = records.get(id)?.parent;
    if (parent) visible.add(parent);
  }
  return { visible, relations };
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';

import type { DiagramGraph } from '@/api/workspaceDiagram';
import { drawGraph } from './drawing';
import { graphInput, projectLayout, titleHeight, type DiagramLayout, type PositionedNode } from './layout';

// The graph of every state fixture of the API, written by TestFixtureGraphs in the Go package. Read
// from disk: an import glob is cached and would miss a fixture added later.
const directory = join(import.meta.dirname, 'fixtures');
const fixtures = readdirSync(directory).map(file => ({
  name: file.replace('.json', ''),
  graph: JSON.parse(readFileSync(join(directory, file), 'utf8')) as DiagramGraph,
}));

type Rectangle = { x: number; y: number; width: number; height: number };
const slack = 0.01;
const overlap = (a: Rectangle, b: Rectangle) =>
  a.x < b.x + b.width - slack && b.x < a.x + a.width - slack && a.y < b.y + b.height - slack && b.y < a.y + a.height - slack;
const within = (inner: Rectangle, outer: Rectangle) =>
  inner.x >= outer.x - slack && inner.y >= outer.y - slack &&
  inner.x + inner.width <= outer.x + outer.width + slack && inner.y + inner.height <= outer.y + outer.height + slack;
const onEdge = (point: { x: number; y: number }, box: Rectangle) => {
  const insideX = point.x >= box.x - slack && point.x <= box.x + box.width + slack;
  const insideY = point.y >= box.y - slack && point.y <= box.y + box.height + slack;
  const onSide = Math.abs(point.x - box.x) < slack || Math.abs(point.x - box.x - box.width) < slack;
  const onTop = Math.abs(point.y - box.y) < slack || Math.abs(point.y - box.y - box.height) < slack;
  return insideX && insideY && (onSide || onTop);
};
const segments = (points: { x: number; y: number }[]) => points.slice(1).map((end, index) => {
  const start = points[index];
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) };
});
/** What a line may not run through: a card, or the title bar of a box. */
const solid = (item: PositionedNode): Rectangle => (item.box ? { ...item, height: titleHeight } : item);

function problems(layout: DiagramLayout) {
  const found: string[] = [];
  const byID = new Map(layout.nodes.map(item => [item.node.id, item]));
  const name = (item: PositionedNode) => item.node.instances[0];
  const ancestors = (item: PositionedNode) => {
    const out: PositionedNode[] = [];
    for (let parent = byID.get(item.node.parent ?? ''); parent; parent = byID.get(parent.node.parent ?? '')) out.push(parent);
    return out;
  };
  layout.nodes.forEach((item, index) => {
    const parent = byID.get(item.node.parent ?? '');
    if (item.node.parent && !parent) found.push(`${name(item)} has no box`);
    if (parent) {
      const body = { ...parent, y: parent.y + titleHeight, height: parent.height - titleHeight };
      if (!within(item, body)) found.push(`${name(item)} leaves ${name(parent)} or lies on its title`);
    }
    for (const other of layout.nodes.slice(index + 1)) {
      const nested = ancestors(item).includes(other) || ancestors(other).includes(item);
      if (!nested && overlap(item, other)) found.push(`${name(item)} overlaps ${name(other)}`);
    }
  });
  for (const line of layout.edges) {
    const source = byID.get(line.edge.source)!, target = byID.get(line.edge.target)!;
    const label = `${name(source)} -> ${name(target)}`;
    if (!onEdge(line.points[0], source)) found.push(`${label} does not start on its card`);
    if (!onEdge(line.points[line.points.length - 1], target)) found.push(`${label} does not end on its card`);
    for (const segment of segments(line.points)) {
      if (segment.width > slack && segment.height > slack) found.push(`${label} is slanted`);
      const thin = { x: segment.x, y: segment.y, width: Math.max(segment.width, 2 * slack + 0.001), height: Math.max(segment.height, 2 * slack + 0.001) };
      for (const item of layout.nodes) if (overlap(thin, solid(item))) found.push(`${label} crosses ${name(item)}`);
    }
  }
  return found;
}

describe('the drawing of every state fixture', () => {
  const cases = fixtures.flatMap(fixture => [{ ...fixture, everything: false }, { ...fixture, everything: true }]);

  it.each(cases)('$name, every resource: $everything', async ({ graph, everything }) => {
    const drawn = drawGraph(graph, everything);
    const layout = projectLayout(await new ELK().layout(graphInput(drawn)), drawn);
    expect(layout.nodes).toHaveLength(drawn.nodes.length);
    expect(layout.edges).toHaveLength(drawn.edges.length);
    expect(problems(layout)).toEqual([]);
  }, 60_000);
});

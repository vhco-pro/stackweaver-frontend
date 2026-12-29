// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';

import type { DiagramGraph, DiagramNode } from '@/api/workspaceDiagram';
import { projectLayout } from './layout';

const node = (id: string, parent?: string): DiagramNode =>
  ({ id, name: id, type: 'aws_vpc', mode: 'managed', provider: 'aws', parent, instances: [id] });

describe('projectLayout', () => {
  // The layout engine lists every link on the root but measures it from the
  // container that holds both ends.
  it('draws a link inside a container from that container', () => {
    const graph: DiagramGraph = {
      nodes: [node('vpc'), node('a', 'vpc'), node('b', 'vpc')],
      edges: [{ source: 'a', target: 'b', kind: 'reference' }],
      instanceEdges: [],
    };
    const link = {
      id: '0', sources: ['a'], targets: ['b'], container: 'vpc',
      sections: [{ id: 's', startPoint: { x: 198, y: 50 }, endPoint: { x: 300, y: 50 } }],
    };
    const layout = projectLayout({
      id: 'workspace',
      children: [{ id: 'vpc', x: 100, y: 200, children: [{ id: 'a', x: 10, y: 20 }, { id: 'b', x: 300, y: 20 }] }],
      edges: [link],
    }, graph);
    expect(layout.edges[0].path).toBe('M 298 247 L 400 247');
  });
});

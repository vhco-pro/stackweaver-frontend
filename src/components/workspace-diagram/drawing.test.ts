// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { DiagramEdge, DiagramGraph, DiagramNode } from '@/api/workspaceDiagram';
import { drawGraph, resourceName, selectionPath } from './drawing';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name + '.json'), 'utf8')) as DiagramGraph;

/** The recorded dependencies drawn by default, by the first instance of each card. */
function dashed(name: string) {
  const graph = fixture(name);
  const drawing = drawGraph(graph, false);
  const address = (id: string) => graph.nodes.find(node => node.id === id)!.instances[0];
  return drawing.edges.filter(edge => edge.kind === 'ordering')
    .map(edge => `${address(edge.source)} -> ${address(edge.target)}`).sort();
}

const node = (id: string, extra: Partial<DiagramNode> = {}): DiagramNode =>
  ({ id, name: id, type: 'aws_vpc', label: 'VPC', mode: 'managed', provider: 'aws', instances: [id], ...extra });
const link = (source: string, target: string, kind: DiagramEdge['kind'] = 'ordering'): DiagramEdge => ({ source, target, kind });

describe('drawGraph', () => {
  it('accounts for every instance of the state', () => {
    const drawing = drawGraph(fixture('aws-network'), false);
    const shown = drawing.nodes.reduce((sum, item) => sum + item.instances.length, 0);
    expect([shown, drawing.folded, drawing.lookups]).toEqual([21, 16, 2]);
    expect(drawGraph(fixture('aws-network'), true)).toMatchObject({ folded: 0, lookups: 0 });
  });

  it('draws lookups when the state holds nothing else', () => {
    const lookup = node('data.aws_region.current', { mode: 'data', lookup: true });
    expect(drawGraph({ nodes: [lookup], edges: [], instanceEdges: [] }, false).nodes).toEqual([lookup]);
  });

  it('draws one line for a pair and prefers the reference', () => {
    const graph = {
      nodes: [node('table'), node('route', { partOf: 'table' }), node('gateway')],
      edges: [link('table', 'gateway'), link('route', 'gateway', 'reference'), link('route', 'table', 'reference')],
      instanceEdges: [],
    };
    expect(drawGraph(graph, false).edges).toEqual([link('table', 'gateway', 'reference')]);
  });

  it('names a resource with its key', () => {
    const subnet = node('s', { type: 'aws_subnet', name: 'public', module: 'module.network["a.b"]', instances: ['module.network["a.b"].aws_subnet.public["eu-west-1a"]'] });
    expect(resourceName(subnet)).toBe('public["eu-west-1a"]');
  });
});

describe('recorded dependencies', () => {
  it('are drawn only where nothing else shows them', () => {
    expect(dashed('aws-network')).toEqual([
      'aws_iam_role.web -> aws_s3_bucket.assets',
      'aws_nat_gateway.main -> aws_internet_gateway.main',
    ]);
    expect(dashed('aws-modules')).toEqual(['production', 'staging'].map(name =>
      `module.network["${name}"].aws_nat_gateway.this -> module.network["${name}"].aws_internet_gateway.this`));
    // Both groups of the loop keep their line, and so does the dependency on another module that a
    // reference already leads into.
    expect(dashed('aws-existing')).toEqual([
      'aws_route53_record.app -> aws_instance.app',
      'aws_security_group.app -> aws_cloudwatch_log_group.network',
      'aws_security_group.cache -> aws_cloudwatch_log_group.network',
      'module.worker.aws_lambda_function.worker -> module.storage.aws_s3_bucket.documents',
    ]);
    expect(dashed('azure-network')).toEqual([]);
    expect(dashed('kubernetes')).toEqual([
      'kubernetes_deployment_v1.web -> kubernetes_config_map_v1.shop',
      'kubernetes_ingress_v1.web -> kubernetes_service_v1.web',
      'kubernetes_service_v1.web -> kubernetes_deployment_v1.web',
    ]);
  });
});

describe('a resource attached to a looked-up one', () => {
  it('is drawn in the state that looks up a network, a zone, a group and a role', () => {
    const shown = drawGraph(fixture('aws-existing'), false).nodes.map(item => item.instances[0]);
    for (const address of ['aws_route53_record.app', 'aws_iam_role_policy.read', 'aws_vpc_security_group_ingress_rule.https',
      'data.aws_route53_zone.company', 'data.aws_iam_role.company', 'data.aws_security_group.ingress']) expect(shown).toContain(address);
    expect(shown).not.toContain('data.aws_subnet.unused');
  });
});

it('leaves out an implied link unless every resource is drawn', () => {
  const nodes = ['function', 'role', 'policy', 'bucket'].map(id => node(id, id === 'policy' ? { partOf: 'role' } : {}));
  const edges = [link('function', 'role', 'reference'), link('policy', 'role', 'reference'), link('policy', 'bucket'), { ...link('function', 'bucket'), implied: true }];
  const drawn = (everything: boolean) => drawGraph({ nodes, edges, instanceEdges: [] }, everything).edges.map(edge => `${edge.source} ${edge.target}`);
  expect(drawn(false)).toEqual(['function role', 'role bucket']);
  expect(drawn(true)).toEqual(['function role', 'policy role', 'policy bucket', 'function bucket']);
});

describe('selectionPath', () => {
  const path = (graph: DiagramGraph, selected: string[]) => {
    const drawing = drawGraph(graph, false);
    const { visible, relations } = selectionPath(graph.nodes, drawing.cardOf, graph.instanceEdges, selected);
    return { visible: [...visible].sort(), relations: [...relations].map(key => (JSON.parse(key) as string[]).join(' ')).sort() };
  };

  it('is empty without a selection', () => {
    expect(path(fixture('aws-network'), [])).toEqual({ visible: [], relations: [] });
  });

  it('follows both ways without turning round', () => {
    const nodes = ['lb', 'web', 'role', 'job'].map(id => node(id));
    const edges = [link('lb', 'web'), link('web', 'role'), link('job', 'role')];
    expect(path({ nodes, edges, instanceEdges: edges }, ['web'])).toEqual({ visible: ['lb', 'role', 'web'], relations: ['lb web', 'web role'] });
  });

  it('follows the links of a folded part from the card it is in', () => {
    const { visible } = path(fixture('aws-network'), ['aws_instance.web[0]']);
    // The listener and the attachment lead from the load balancer over the target group.
    expect(visible).toContain('aws_lb.web → aws_vpc.main');
    expect(visible).not.toContain('aws_instance.web → aws_subnet.private[1]');
  });

  it('stays fast for parts of cards with many instances', () => {
    const many = (id: string) => node(id, { instances: Array.from({ length: 500 }, (_, index) => `${id}[${index}]`) });
    const part = (id: string, partOf: string) => node(id, { partOf, instances: Array.from({ length: 500 }, (_, index) => `${id}[${index}]`) });
    const graph = {
      nodes: [many('a'), many('b'), part('pa', 'a'), part('pb', 'b')], edges: [link('pa', 'pb', 'reference')],
      instanceEdges: Array.from({ length: 5000 }, (_, index) => link(`pa[${index % 500}]`, `pb[${(index * 7) % 500}]`, 'reference')),
    };
    const started = performance.now();
    expect(path(graph, ['a[0]'])).toEqual({ visible: ['a', 'b'], relations: ['a b'] });
    expect(performance.now() - started).toBeLessThan(500);
  });
});

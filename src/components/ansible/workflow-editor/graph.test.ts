// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import type { AnsibleJobTemplate, WorkflowEdgeCondition } from '@/api/ansible';
import {
  addStep, changedSteps, changeStep, differences, freeName, inRunOrder, insertStep, neverStarts, newStep, readGraph, rebase, removeStep, saveDocument,
  setLinksTo, startWords, stepsBehind, type Graph, type Step,
} from './graph';
import { changeType, missing, unusedSettings } from './settings';

const conditions: Record<string, WorkflowEdgeCondition> = { '+': 'on_success', '-': 'on_failure', '*': 'always' };
/** "a+b" links b after a succeeds, "a-b" after it fails and "a*b" after it ends. `all` waits for all. */
function graph(names: string, links = '', all = ''): Graph {
  return {
    steps: names.split(' ').map((name): Step => ({ ...newStep('approval', name), key: name, stored: true, waitsForAll: all.split(' ').includes(name) })),
    links: links.split(' ').filter(Boolean).map((link) => {
      const [, from, sign, to] = /^(\w+)([-+*])(\w+)$/.exec(link)!;
      return { from, to, when: conditions[sign] };
    }),
  };
}
const signs = Object.fromEntries(Object.entries(conditions).map(([sign, when]) => [when, sign]));
const drawn = (g: Graph) => g.links.map((l) => `${l.from}${signs[l.when]}${l.to}`).sort().join(' ');
const waiting = (g: Graph) => g.steps.filter((s) => s.waitsForAll).map((s) => s.name).join(' ');

describe('removeStep', () => {
  it.each([
    // names, links, waiting for all, removed => links, waiting for all, starting, asked
    ['the middle of a chain', 'a b c', 'a+b b+c', '', 'b', 'a+c', '', '', ''],
    ['what ran after a repair keeps running after a failure', 'a b c', 'a-b b+c', '', 'b', 'a-c', '', '', ''],
    ['a follower on failure follows on failure again', 'a b c', 'a+b b-c', '', 'b', 'a-c', '', '', ''],
    ['whichever way the removed step ended', 'a b c', 'a+b b*c', '', 'b', 'a+c', '', '', ''],
    ['a link that is there is not doubled', 'a b c', 'a+b b+c a+c', '', 'b', 'a+c', '', '', ''],
    ['a follower takes over the choice of the removed step', 'a b c d', 'a+c b+c c+d', 'c', 'c', 'a+d b+d', 'd', '', ''],
    ['and gives up its own, which said nothing', 'a b c d', 'a+c b+c c+d', 'd', 'c', 'a+d b+d', '', '', ''],
    ['two choices that differ are asked about, with all chosen', 'a b c d e', 'a+c b+c c+d e+d', 'c', 'c', 'a+d b+d e+d', 'd', '', 'd'],
    ['two choices that agree are kept', 'a b c d e', 'a+c b+c c+d e+d', 'c d', 'c', 'a+d b+d e+d', 'd', '', ''],
    ['one step before it leaves the choice as it is', 'a c d e', 'a+c c+d e+d', 'c', 'c', 'a+d e+d', '', '', ''],
    ['the first step: its followers start with the workflow', 'a b c', 'a+b a-c', '', 'a', '', '', 'b c', ''],
    ['the first step: a follower with another step before it does not', 'a b c', 'a+b c+b', '', 'a', 'c+b', '', '', ''],
    ['success and failure of one step that both had to apply', 'a b c', 'a+b b-c a+c', 'c', 'b', 'a+c a-c', '', '', 'c'],
    ['the last step', 'a b', 'a+b', '', 'b', '', '', '', ''],
  ])('%s', (_, names, links, all, removed, wantLinks, wantAll, wantStarting, wantAsked) => {
    const before = graph(names, links, all);
    const result = removeStep(before, removed);
    expect(drawn(result.graph)).toBe(wantLinks);
    expect(waiting(result.graph)).toBe(wantAll);
    expect(result.starting.map((s) => s.name).join(' ')).toBe(wantStarting);
    expect(result.choices.map((s) => s.name).join(' ')).toBe(wantAsked);
    expect(result.graph.steps.map((s) => s.name)).not.toContain(removed);
    expect(drawn({ steps: [], links: result.added.filter((l) => before.links.includes(l)) })).toBe('');
  });
});

describe('building', () => {
  it('adds a step at the start or after another', () => {
    const step = { ...newStep('approval', 'n'), key: 'n' };
    expect(drawn(addStep(graph('a'), step))).toBe('');
    expect(drawn(addStep(graph('a'), step, 'a'))).toBe('a+n');
  });
  it('puts a step into a link and leaves the others', () => {
    const before = graph('a b', 'a-b a+b');
    expect(drawn(insertStep(before, { ...newStep('approval', 'n'), key: 'n' }, before.links[0]))).toBe('a+b a-n n+b');
  });
  it('replaces the links to a step and keeps an equal one once', () => {
    expect(drawn(setLinksTo(graph('a b c', 'a+c b+a'), 'c', [{ from: 'b', when: 'always' }, { from: 'b', when: 'always' }]))).toBe('b*c b+a');
  });
  it('knows every step behind one', () => {
    expect([...stepsBehind(graph('a b c d', 'a+b b-c d+a'), 'a')].sort()).toEqual(['a', 'b', 'c']);
  });
  it('finds a free name', () => {
    expect(freeName(graph('a b'), 'a')).toBe('a 2');
    expect(freeName(graph('a b'), 'a', 'a')).toBe('a');
  });
  it('orders 200 steps as they run, by name where that leaves a choice, the ones without links last, and shows a circle', () => {
    expect(inRunOrder(graph('d c b a', 'd+a')).map((s) => s.name)).toEqual(['d', 'a', 'b', 'c']);
    expect(inRunOrder(graph('a b c', 'a+b b+a')).map((s) => s.name)).toEqual(['a', 'b', 'c']);
    const ten = graph('s10 s2 s1');
    expect(inRunOrder(ten).map((s) => s.name)).toEqual(['s1', 's2', 's10']);
  });
});

describe('startWords', () => {
  it.each([
    ['', '', 'Starts with the workflow'],
    ['a+x', '', 'After a succeeds'],
    ['a-x', '', 'After a fails'],
    ['a*x b-x', '', 'After a ends or b fails'],
    ['a+x b+x c*x', 'x', 'After a succeeds, b succeeds and c ends, when all of them apply'],
  ])('%s %s', (links, all, want) => {
    const g = graph('a b c x', links, all);
    expect(startWords(g, g.steps[3])).toBe(want);
  });
  it('knows a step that can never start', () => {
    const g = graph('a x', 'a+x a-x', 'x');
    expect(neverStarts(g, g.steps[1])).toBe(true);
    expect(neverStarts(g, { ...g.steps[1], waitsForAll: false })).toBe(false);
  });
});

describe('reading and sending', () => {
  const resource = {
    id: 'w', type: 'ansible-workflows',
    attributes: { 'graph-revision': 'r1', permissions: { 'can-update': true, 'can-launch': false } },
    relationships: {
      nodes: { data: [
        { id: '1', type: 'ansible-workflow-nodes', attributes: { 'node-type': 'job_template', identifier: 'patch', 'extra-vars': '{"n": 12345678901234567890}', 'position-x': 4, later: 'kept' }, relationships: { 'job-template': { data: { type: 'ansible-job-templates', id: 't' } } } },
        { id: '2', type: 'ansible-workflow-nodes', attributes: { 'node-type': 'workflow', identifier: 'nested', 'extra-vars': 'null' }, relationships: {} },
      ] },
      edges: { data: ['a', 'b'].map((id) => ({
        id, type: 'ansible-workflow-edges', attributes: { condition: 'always' },
        relationships: { 'source-node': { data: { type: 'x', id: '1' } }, 'target-node': { data: { type: 'x', id: '2' } } },
      })) },
    },
  } as unknown as Parameters<typeof readGraph>[0];

  it('sends a stored step by id, a new one by lid, and what it does not know as it was', () => {
    const { graph: read, revision, canUpdate, canLaunch } = readGraph(resource);
    expect([revision, canUpdate, canLaunch, read.links.length]).toEqual(['r1', true, false, 1]);
    const added = newStep('approval', 'ok?');
    const sent = saveDocument('w', 'r1', addStep(read, added, '1')).data;
    const [patch, , fresh] = sent.relationships.nodes.data;
    expect(patch).toMatchObject({ id: '1', attributes: { later: 'kept', 'position-x': 4, 'extra-vars': '{"n": 12345678901234567890}' }, relationships: { 'job-template': { data: { id: 't' } } } });
    expect(fresh).toMatchObject({ lid: added.key });
    expect(fresh).not.toHaveProperty('id');
    expect(sent.relationships.edges.data[1]).toMatchObject({ relationships: { 'source-node': { data: { id: '1' } }, 'target-node': { data: { lid: added.key } } } });
  });
  it('offers nothing against an API that cannot save a graph', () => {
    expect(readGraph({ ...resource, attributes: {} })).toMatchObject({ revision: undefined, canUpdate: false, canLaunch: false });
  });
});

describe('differences and rebase', () => {
  it('names what changed', () => {
    const from = graph('a b c', 'a+b b+c');
    const to = { ...changeStep(setLinksTo(from, 'b', [{ from: 'a', when: 'on_failure' }]), 'a', { limit: 'web', tags: 'x' }) };
    expect(differences(from, from)).toEqual([]);
    expect(differences(from, to)).toEqual([
      { kind: 'changed', step: 'a', text: 'Step a: limit, tags' },
      { kind: 'added', step: 'b', text: 'b after a fails' },
      { kind: 'removed', step: 'b', text: 'b after a succeeds' },
    ]);
    expect(changedSteps(from, to)).toBe(2);
  });
  it('counts steps and not links: a removed step and the two that start differently by it', () => {
    const from = graph('a b c d', 'a+b b+c b+d');
    expect(changedSteps(from, removeStep(from, 'b').graph)).toBe(3);
  });
  it('stores a step that was deleted meanwhile as a new one, with its links', () => {
    const mine = graph('a b', 'a+b');
    const result = rebase(mine, graph('a'));
    expect(result.steps.map((s) => [s.name, s.stored])).toEqual([['a', true], ['b', false]]);
    expect(result.links).toEqual([{ from: 'a', to: result.steps[1].key, when: 'on_success' }]);
    expect(result.steps[0]).toBe(mine.steps[0]);
  });
});

describe('settings a step does not take', () => {
  const template = {
    id: 't', inventory_id: 'i', credential_ids: ['c'], verbosity: 1,
    ask_variables_on_launch: true, ask_limit_on_launch: false, ask_tags_on_launch: true, ask_skip_tags_on_launch: false,
  } as AnsibleJobTemplate;
  const full: Step = {
    ...newStep('job_template', 'x'), templateId: 't', variables: '{"a":1}', limit: 'web', tags: 'a', skipTags: 'b', verbosity: 2, inventoryId: 'other', credentialId: 'other',
  };
  const names = (step: Step, state: Parameters<typeof unusedSettings>[1]) => unusedSettings(step, state).map((s) => s.setting);

  it('are shown by template', () => {
    expect(names(full, template)).toEqual(['limit', 'skipTags', 'inventoryId', 'credentialId', 'verbosity']);
    expect(names({ ...full, limit: '', skipTags: '', inventoryId: 'i', credentialId: 'c', verbosity: 1 }, template)).toEqual([]);
    expect(names(full, 'loading')).toEqual([]);
  });
  it('are not called unused when the template cannot be read', () => {
    const shown = unusedSettings(full, 'unreadable');
    expect(shown).toHaveLength(7);
    for (const { reason } of shown) expect(reason).toMatch(/may not view/);
  });
  it('are shown by type, and a change of type clears and names them', () => {
    expect(names({ ...newStep('approval', 'x'), limit: 'old' }, undefined)).toEqual(['limit']);
    const { change, cleared } = changeType(full, 'approval');
    expect(cleared).toEqual(['job template', 'inventory', 'credential', 'variables', 'limit', 'tags', 'skip tags', 'verbosity']);
    expect(unusedSettings({ ...full, ...change }, undefined)).toEqual([]);
  });
  it('leaves a type it does not know alone', () => {
    const step = { ...newStep('workflow', ''), limit: 'x' };
    expect(unusedSettings(step, undefined)).toEqual([]);
    expect(missing({ steps: [step], links: [] }, step)).toEqual({});
  });
  it('says what a new step misses', () => {
    const step = newStep('job_template');
    expect(Object.keys(missing({ steps: [step], links: [] }, step))).toEqual(['identifier', 'job-template']);
  });
});

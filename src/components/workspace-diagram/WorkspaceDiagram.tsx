// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowUpRight, Box, Clock3, Database, Focus, GitBranch, Layers3, Loader2,
  Maximize, Minus, Network, Plus, RefreshCw, Search, Shield, X,
} from 'lucide-react';

import { DiagramRequestError, workspaceDiagramApi, type DiagramGraph, type DiagramNode, type DiagramPage, type DiagramStatus } from '@/api/workspaceDiagram';
import { CodeBlock } from '@/components/code/CodeBlock';
import { ProviderIcon } from '@/components/runs/ProviderIcon';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { SearchField } from '@/components/ui/search-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useMountEffect } from '@/hooks/useMountEffect';
import { brandById } from '@/lib/brands';
import { drawGraph, resourceName, selectionPath, type Drawing } from './drawing';
import { cloudIcon } from './icons';
import { titleHeight } from './layout';
import { useDiagramLayout } from './hooks/useDiagramLayout';
import './diagram.css';

// A Select item cannot have an empty value.
const latest = 'latest';
// Without a fresh access check the diagram is hidden at once, and dropped later.
// A large graph can block the page past the first limit, and dropping it there
// would load and arrange it again, without end.
const hideAfter = 5000;
const clearAfter = 30000;
const allInstances = 'all';
const smallestScale = 0.18;

type Point = { x: number; y: number };
type View = Point & { scale: number };

const statusText: Record<Exclude<DiagramStatus, 'ready'>, string> = {
  'no-state': 'Save a Terraform or OpenTofu state to see a diagram.',
  unverified: 'This state version could not be verified for Diagram. You can still view it in States.',
  'too-large': 'This state is too large to draw. Diagram reads states up to 32 MiB with up to 2,000 resource instances and 100,000 recorded dependencies, and draws up to 10,000 links. You can still view it in States.',
  encrypted: 'This state is encrypted by OpenTofu. Diagram cannot decode it.',
  unsupported: 'This saved state format is unavailable in Diagram.',
};

const providerBrandIds: Record<string, string> = {
  azurerm: 'azure',
  azuread: 'microsoft-entra',
  google: 'google-cloud',
};

function GenericIcon({ node }: { node: DiagramNode }) {
  const role = node.type.toLowerCase();
  const Icon = /security_group|security_list|firewall/.test(role) ? Shield
    : /database|postgres|mysql|redis|cache|sql|_db_/.test(role) ? Database
    : /subnet|network|gateway|vpc|vcn|router/.test(role) ? Network
    : node.group ? Layers3 : node.mode === 'data' ? Search : Box;
  return <Icon size={17} aria-hidden />;
}

/** The provider's own icon for the type, or a generic one where there is none. */
function ResourceIcon({ node }: { node: DiagramNode }) {
  const source = cloudIcon(node.icon);
  const [failed, setFailed] = useState('');
  return <span className="diagram-node-icon" data-official={(!!source && failed !== source) || undefined}>
    {source && failed !== source
      ? <img src={source} alt="" aria-hidden="true" loading="lazy" draggable={false} onError={() => setFailed(source)} />
      : <GenericIcon node={node} />}
  </span>;
}

// What it is and what it is called. Resources of different modules often share a name.
function NodeName({ node, fallback }: { node?: DiagramNode; fallback?: string }) {
  if (!node) return <span className="diagram-name">{fallback}</span>;
  return <span className="diagram-name"><small>{node.label}</small>{resourceName(node)}{node.module && <small>{node.module}</small>}</span>;
}

const other = 'Other';

/** The cards by the category of their type, network first and in alphabetical order. */
function byCategory(nodes: DiagramNode[]) {
  const groups = new Map<string, DiagramNode[]>();
  for (const node of nodes) {
    const category = node.category || other;
    groups.set(category, [...groups.get(category) ?? [], node]);
  }
  const rank = (category: string) => (/network/i.test(category) ? 0 : category === other ? 2 : 1);
  const title = (node: DiagramNode) => [node.label, node.module, resourceName(node)].join(' ');
  for (const items of groups.values()) items.sort((a, b) => title(a).localeCompare(title(b), undefined, { numeric: true }));
  return [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

const arrow = (kind = 'reference') => `url(#diagram-arrow-${kind})`;

function boxKind(node: DiagramNode) {
  if (/subnet/.test(node.type)) return 'subnet';
  return /vpc|vcn|network/.test(node.type) ? 'network' : 'group';
}

function ResourceProvider({ reference }: { reference: string }) {
  const match = /(?:^|\.)provider\["([^"]+)"\](?:\.(.+))?$/.exec(reference);
  const source = match?.[1] ?? reference;
  const provider = source.slice(source.lastIndexOf('/') + 1);
  const builtIn = source === 'terraform.io/builtin/terraform';
  const brand = providerBrandIds[provider] ?? provider;
  const name = builtIn ? 'OpenTofu built-in' : brandById(brand, 'all')?.name ?? provider;
  const details = match?.[2] ? `${source} · ${match[2]}` : source;
  return (
    <div className="diagram-provider" title={reference}>
      <span className="diagram-provider-icon"><ProviderIcon providerName={provider} /></span>
      <div>
        <strong>{name}</strong>
        {details !== name && <small>{details}</small>}
      </div>
    </div>
  );
}

function zoomAt(view: View, point: Point, amount: number): View {
  const scale = Math.min(3, Math.max(smallestScale, view.scale * amount));
  const ratio = scale / view.scale;
  return { scale, x: point.x - ((point.x - view.x) * ratio), y: point.y - ((point.y - view.y) * ratio) };
}

function pointerShape(pointers: Map<number, Point>) {
  const [first, second] = pointers.values();
  if (!second) return { center: first, span: 0 };
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    span: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

interface DiagramCanvasProps {
  graph: DiagramGraph;
  drawing: Drawing;
  everything: boolean;
  setEverything: (everything: boolean) => void;
}

function DiagramCanvas({ graph, drawing, everything, setEverything }: DiagramCanvasProps) {
  const [selected, setSelected] = useState('');
  const [selectedInstance, setSelectedInstance] = useState('');
  const [focus, setFocus] = useState(false);
  const [ordering, setOrdering] = useState(true);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<View>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const canvas = useRef<HTMLDivElement>(null);
  const lines = useRef<SVGSVGElement>(null);
  const pointed = useRef<string>(undefined);
  const gesture = useRef(new Map<number, Point>());
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 });
  const reducedSearch = search.trim().toLowerCase();

  useMountEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const bounds = element!.getBoundingClientRect();
      setView(zoomAt(viewRef.current, { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, Math.exp(-event.deltaY * 0.0016)));
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
    };
  });

  const { cardOf } = drawing;
  const hidden = drawing.folded + drawing.lookups;
  const availableEdges = useMemo(() => drawing.edges.filter(edge => ordering || edge.kind !== 'ordering'), [drawing, ordering]);
  const byID = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph.nodes]);
  const instanceToNode = useMemo(() => new Map(graph.nodes.flatMap(node => node.instances.map(instance => [instance, node.id] as const))), [graph.nodes]);
  const inspected = byID.get(selected);
  const selectedCard = cardOf.get(selected) ?? selected;
  const links = useMemo(() => graph.instanceEdges.filter(edge => ordering || edge.kind !== 'ordering'), [graph.instanceEdges, ordering]);
  const path = useMemo(() => selectionPath(graph.nodes, cardOf, links, selectedInstance ? [selectedInstance] : inspected?.instances ?? []),
    [cardOf, graph.nodes, inspected, links, selectedInstance]);
  const related = useCallback((edge: { source: string; target: string }) => path.relations.has(JSON.stringify([edge.source, edge.target])), [path]);
  const focusPath = focus ? path : undefined;
  const visibleGraph = useMemo(() => {
    const nodes = focusPath ? drawing.nodes.filter(node => focusPath.visible.has(node.id)) : drawing.nodes;
    const edges = focusPath ? availableEdges.filter(edge => focusPath.relations.has(JSON.stringify([edge.source, edge.target]))) : availableEdges;
    return { nodes, edges };
  }, [drawing, availableEdges, focusPath]);
  const { result, retry } = useDiagramLayout(visibleGraph);
  const layout = result?.layout;
  const matches = reducedSearch ? graph.nodes.filter(node =>
    [node.name, node.label, node.type, node.service ?? '', ...node.instances].some(value => value.toLowerCase().includes(reducedSearch))) : [];
  const matchesID = new Set(matches.map(node => cardOf.get(node.id)));
  // On a wide canvas the inspector lies over its right side, so the graph keeps the full width.
  const overlay = size.width > 620;
  const inspectorWidth = overlay && inspected ? 280 : 0;
  const width = focus ? size.width - inspectorWidth : size.width;
  function fit(smallest: number): View {
    if (!layout) return { scale: 1, x: 0, y: 0 };
    // The strip at the bottom belongs to the zoom buttons.
    const height = size.height - 50;
    const scale = Math.max(smallest, Math.min(1.13, (width - 26) / layout.width, height / layout.height));
    // What does not fit starts at its upper left corner.
    return { scale, x: Math.max(0, (width - layout.width * scale) / 2), y: Math.max(0, (height - layout.height * scale) / 2) };
  }
  // A graph opens large enough to read, from its upper left corner. Fit graph shows the whole.
  const transform = view ?? fit(overlay ? 0.4 : 0.5);
  const { x, y, scale: currentScale } = transform;
  useLayoutEffect(() => { viewRef.current = { x, y, scale: currentScale }; }, [x, y, currentScale]);

  function select(id: string, center: boolean) {
    setSelected(id);
    setSelectedInstance('');
    const card = layout?.nodes.find(item => item.node.id === cardOf.get(id));
    if (!center) {
      const hiddenPart = card ? transform.x + (card.x + card.width) * transform.scale - (size.width - (overlay ? 296 : 0)) : 0;
      if (hiddenPart > 0 && !card?.box) setView({ ...transform, x: transform.x - hiddenPart });
      return;
    }
    // A lookup is only drawn with every resource shown.
    if (!card && !focus && !drawing.nodes.some(node => node.id === cardOf.get(id))) setEverything(true);
    if (!card) { setView(undefined); return; }
    const targetScale = Math.max(transform.scale, 0.85);
    setView({ scale: targetScale, x: (size.width - (overlay ? 280 : 0)) / 2 - (card.x + card.width / 2) * targetScale,
      y: size.height / 2 - (card.y + card.height / 2) * targetScale });
  }

  const groups = useMemo(() => byCategory(drawing.nodes), [drawing]);

  function adjustZoom(amount: number) {
    setView(zoomAt(transform, { x: size.width / 2, y: size.height / 2 }, amount));
  }

  // Marks the lines of the card under the pointer or the keyboard focus. Done on the elements: a large
  // graph is too slow to render again for each card the pointer passes.
  function point(target: EventTarget) {
    const svg = lines.current;
    if (!svg) return;
    const id = (target as Element).closest<HTMLElement>('.diagram-node')?.dataset.id;
    if (pointed.current === id) return;
    pointed.current = id;
    for (const path of svg.querySelectorAll<SVGPathElement>('path[data-source]')) {
      const near = !!id && (path.dataset.source === id || path.dataset.target === id);
      path.toggleAttribute('data-near', near);
      path.setAttribute('marker-end', arrow(near || path.dataset.state === 'related' ? 'related' : path.dataset.kind));
    }
    svg.toggleAttribute('data-pointed', !!id && !!svg.querySelector('path[data-near]'));
  }

  function startPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    gesture.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePointer(event: PointerEvent<HTMLDivElement>) {
    const pointers = gesture.current;
    if (!pointers.has(event.pointerId)) return;
    const before = pointerShape(pointers);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = pointerShape(pointers);
    const bounds = event.currentTarget.getBoundingClientRect();
    const previous = viewRef.current;
    const next = before.span > 0 && after.span > 0
      ? zoomAt(previous, { x: before.center.x - bounds.left, y: before.center.y - bounds.top }, after.span / before.span) : previous;
    const updated = { scale: next.scale, x: next.x + after.center.x - before.center.x, y: next.y + after.center.y - before.center.y };
    viewRef.current = updated;
    setView(updated);
  }
  function stopPointer(event: PointerEvent<HTMLDivElement>) {
    gesture.current.delete(event.pointerId);
  }

  const parts = graph.nodes.filter(node => node.partOf === selected);
  const own = new Set([selected, ...parts.map(node => node.id)]);
  const around: string[] = [];
  for (let parent = inspected?.parent; parent; parent = byID.get(parent)?.parent) around.push(parent);
  const connected = (from: 'source' | 'target') => {
    const to = from === 'source' ? 'target' : 'source';
    const ids = selectedInstance
      ? links.filter(edge => edge[from] === selectedInstance).map(edge => instanceToNode.get(edge[to]) ?? edge[to])
      : graph.edges.filter(edge => (ordering || edge.kind !== 'ordering') && (everything || !edge.implied) && own.has(edge[from])).map(edge => edge[to]);
    return ids.map(id => (own.has(id) ? id : cardOf.get(id) ?? id)).filter(id => !own.has(id));
  };
  function connections(label: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return null;
    return <div className="diagram-detail-row">
      <h4>{label}</h4>
      <div className="diagram-connections">
        {unique.map(id => <button key={id} type="button" onClick={() => select(id, true)}>
          <NodeName node={byID.get(id)} fallback={id} /><ArrowUpRight size={13} aria-hidden />
        </button>)}
      </div>
    </div>;
  }

  return <>
    <div className="diagram-tools">
      <div className="diagram-search">
        <SearchField aria-label="Search resources" type="search" size="sm" value={search} placeholder="Search resources…"
          onChange={event => setSearch(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && matches.length) { select(matches[0].id, true); setSearch(''); }
            if (event.key === 'Escape') setSearch('');
          }} />
        {reducedSearch && <div className="diagram-search-results">
          {matches.length ? matches.slice(0, 10).map(node => <button key={node.id} type="button"
            onClick={() => { select(node.id, true); setSearch(''); }}>
            <strong>{resourceName(node)}</strong><small>{[node.label, node.module].filter(Boolean).join(' · ')}</small>
          </button>) : <p>No matching resources</p>}
        </div>}
      </div>
      <div className="diagram-ordering">
        <Checkbox id="diagram-ordering" checked={ordering} onCheckedChange={checked => setOrdering(checked === true)} />
        <Label variant="choice" htmlFor="diagram-ordering">Recorded dependencies</Label>
      </div>
      {(everything || hidden > 0) && <div className="diagram-ordering">
        <Checkbox id="diagram-everything" checked={everything} onCheckedChange={checked => { setEverything(checked === true); setView(undefined); }} />
        <Label variant="choice" htmlFor="diagram-everything">Every resource{hidden > 0 && ` (${hidden} more)`}</Label>
      </div>}
      {focus && <Button variant="outline" size="sm" onClick={() => { setFocus(false); setView(undefined); }}>Show all</Button>}
    </div>
    <div className="diagram-body" data-overlay={overlay || undefined}>
      <div className="diagram-canvas" ref={canvas} aria-label="Interactive resource graph" role="region"
        tabIndex={0} onPointerDown={startPointer} onPointerMove={movePointer}
        onPointerUp={stopPointer} onPointerCancel={stopPointer} onLostPointerCapture={stopPointer}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          const movement = { ArrowLeft: [28, 0], ArrowRight: [-28, 0], ArrowUp: [0, 28], ArrowDown: [0, -28] }[event.key];
          if (movement) {
            event.preventDefault();
            setView({ ...transform, x: transform.x + movement[0], y: transform.y + movement[1] });
          }
          if (event.key === '+' || event.key === '=') adjustZoom(1.2);
          if (event.key === '-') adjustZoom(1 / 1.2);
          if (event.key === '0') setView(fit(smallestScale));
        }}>
        {!layout && <div className="diagram-canvas-message" role="status">
          {result?.error ? <>{result.error}<Button variant="outline" size="sm" onClick={retry}>Retry layout</Button></>
            : <><Loader2 size={18} className="motion-safe:animate-spin" aria-hidden /> Arranging resources…</>}
        </div>}
        {layout && <div className="diagram-world" onPointerOver={event => point(event.target)} onPointerLeave={event => point(event.currentTarget)}
          onFocus={event => point(event.target)} onBlur={event => point(event.currentTarget)} style={{ width: layout.width, height: layout.height,
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}>
          {layout.nodes.filter(item => item.box).map(item => (
            <div key={item.node.id} className="diagram-container" data-kind={boxKind(item.node)} data-mode={item.node.mode}
              data-dim={(!!selected && !path.visible.has(item.node.id)) || undefined}
              style={{ left: item.x, top: item.y, width: item.width, height: item.height, zIndex: item.depth }} />
          ))}
          <svg ref={lines} className="diagram-lines" width={layout.width} height={layout.height} aria-hidden>
            <defs>{['reference', 'ordering', 'related'].map(kind => <marker key={kind} id={'diagram-arrow-' + kind} data-kind={kind}
              viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z" /></marker>)}</defs>
            {layout.edges.map(item => {
              const state = selected ? (related(item.edge) ? 'related' : 'muted') : undefined;
              return <path key={item.id} d={item.path} data-kind={item.edge.kind} data-state={state} data-source={item.edge.source} data-target={item.edge.target}
                markerEnd={arrow(state === 'related' ? state : item.edge.kind)} />;
            })}
          </svg>
          {layout.nodes.map(item => {
            const node = item.node;
            const dim = reducedSearch ? !matchesID.has(node.id) : !!selected && !path.visible.has(node.id);
            const name = resourceName(node);
            return <button type="button" key={node.id} className={item.box ? 'diagram-node diagram-box-title' : 'diagram-node'} title={node.instances.join('\n')}
              aria-label={[name, node.label, node.module].filter(Boolean).join(' · ')} aria-current={selectedCard === node.id || undefined} data-dim={dim || undefined}
              data-kind={item.box ? boxKind(node) : undefined} data-empty={(item.box && item.height < titleHeight + 20) || undefined} data-mode={node.mode} data-id={node.id} data-address={node.instances[0]}
              onClick={() => select(node.id, false)}
              style={{ left: item.x, top: item.y, width: item.width, height: item.box ? titleHeight + (item.module ? 14 : 0) : item.height }}>
              <ResourceIcon node={node} />
              <span className="diagram-node-title"><small>{node.label}</small><strong>{name}</strong>{item.module && <em>{item.module}</em>}</span>
              {node.instances.length > 1 && <span className="diagram-node-count">×{node.instances.length}</span>}
            </button>;
          })}
        </div>}
        <div className="diagram-zoom">
          <button type="button" onClick={() => adjustZoom(1 / 1.24)} aria-label="Zoom out"><Minus size={16} /></button>
          <span aria-label="Zoom level">{Math.round(transform.scale * 100)}%</span>
          <button type="button" onClick={() => adjustZoom(1.24)} aria-label="Zoom in"><Plus size={16} /></button>
          <button type="button" onClick={() => setView(fit(smallestScale))} aria-label="Fit graph" title="Fit graph"><Maximize size={16} /></button>
        </div>
      </div>
      {inspected && <aside className="diagram-inspector" aria-label="Resource inspector">
          <div className="diagram-detail-head">
            <ResourceIcon node={inspected} />
            <div><h3>{resourceName(inspected)}</h3><span>{inspected.label}</span></div>
            <TooltipProvider delayDuration={250}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" size="icon" variant="ghost" className="diagram-inspector-action"
                    aria-label="Focus resource" aria-pressed={focus} onClick={() => { setFocus(value => !value); setView(undefined); }}>
                    <Focus size={17} aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{focus ? 'Show all resources' : 'Focus resource'}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Button type="button" size="icon" variant="ghost" className="diagram-inspector-action"
              aria-label="Clear selection" onClick={() => { setSelected(''); setSelectedInstance(''); setFocus(false); }}>
              <X size={17} aria-hidden />
            </Button>
          </div>
          <div className="diagram-detail-row"><h4>{inspected.instances.length === 1 ? 'Address' : 'Instance addresses'}</h4>
            {inspected.instances.length === 1 ? <CodeBlock className="diagram-address" language="hcl" label="Resource address" code={inspected.instances[0]} /> :
              <Select value={selectedInstance || allInstances} onValueChange={value => {
                setSelectedInstance(value === allInstances ? '' : value);
                setView(undefined);
              }}>
                <SelectTrigger aria-label="Inspect instance" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={allInstances}>All instances ({inspected.instances.length})</SelectItem>
                  {inspected.instances.map(address => <SelectItem key={address} value={address}>{address}</SelectItem>)}
                </SelectContent>
              </Select>}
            {!!selectedInstance && <CodeBlock className="diagram-address" language="hcl" label="Instance address" code={selectedInstance} />}
          </div>
          {!!inspected.provider && <div className="diagram-detail-row">
            <h4>Provider</h4>
            <ResourceProvider reference={inspected.provider} />
          </div>}
          {connections('Inside', around)}
          {inspected.partOf && connections('Part of', [inspected.partOf])}
          {connections('Depends on', connected('source'))}
          {connections('Depended on by', connected('target'))}
          {connections('Includes', parts.map(node => node.id))}
      </aside>}
    </div>
    <div className="diagram-legend">
      <span>An arrow points from a resource to the one it uses.</span>
      <span><i /> Named in its settings</span>
      {ordering && <span><i className="diagram-dashed" /> Recorded dependency</span>}
      <span>A box is a network, subnet or group with what lies in it.</span>
      {drawing.nodes.some(node => node.mode === 'data') && <span>A dashed outline is a data source.</span>}
    </div>
    <section className="diagram-resources" aria-label="Resources in the diagram"><div>
      {groups.map(([category, nodes]) => <div key={category}>
        <h3>{category}</h3>
        <ul>{nodes.map(node => <li key={node.id}><button type="button" onClick={() => select(node.id, true)}>
          <ResourceIcon node={node} /><NodeName node={node} /><ArrowDownRight size={14} aria-hidden />
        </button></li>)}</ul>
      </div>)}
    </div></section>
  </>;
}

interface WorkspaceDiagramProps {
  workspaceID: string;
  sessionID: string;
  confirmedAt: number;
  renew: () => void;
  showStates: () => void;
}

export default function WorkspaceDiagram({ workspaceID, sessionID, confirmedAt, renew, showStates }: WorkspaceDiagramProps) {
  const [now, setNow] = useState(Date.now);
  const [visibilitySince, setVisibilitySince] = useState(0);
  const renewRef = useRef(renew);
  useLayoutEffect(() => { renewRef.current = renew; }, [renew]);
  const showStatesRef = useRef(showStates);
  useLayoutEffect(() => { showStatesRef.current = showStates; }, [showStates]);
  const openStates = useCallback(() => showStatesRef.current(), []);
  useMountEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    function retire() {
      const now = Date.now();
      setNow(now);
      setVisibilitySince(document.visibilityState === 'visible' ? now : Number.MAX_SAFE_INTEGER);
      if (document.visibilityState === 'visible') renewRef.current();
    }
    document.addEventListener('visibilitychange', retire);
    window.addEventListener('pageshow', retire);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', retire);
      window.removeEventListener('pageshow', retire);
    };
  });
  const age = now - confirmedAt;
  const stale = confirmedAt < visibilitySince || age >= hideAfter;
  return <>
    {stale && <p className="diagram-empty" role="status">Checking Diagram access…</p>}
    {age < clearAfter && <div hidden={stale}>
      <DiagramView workspaceID={workspaceID} sessionID={sessionID} showStates={openStates} />
    </div>}
  </>;
}

// Memoised: the freshness clock above ticks four times a second, and rendering a
// large graph that often blocks the page.
const DiagramView = memo(function DiagramView({ workspaceID, sessionID, showStates }: Pick<WorkspaceDiagramProps, 'workspaceID' | 'sessionID' | 'showStates'>) {
  const [selection, setSelection] = useState('');
  const queryClient = useQueryClient();
  const graph = useQuery({
    queryKey: ['workspace-diagram', workspaceID, sessionID, selection],
    queryFn: ({ signal }) => workspaceDiagramApi.graph(workspaceID, sessionID, selection, signal),
    gcTime: 0,
    retry: (failures, error) => failures === 0 && error instanceof DiagramRequestError && error.status === 503,
    retryDelay: 1000,
  });
  const historyKey = ['workspace-diagram-versions', workspaceID, sessionID];
  const firstPage: DiagramPage = { page: 1 };
  const history = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: ({ pageParam, signal }) => workspaceDiagramApi.versions(workspaceID, sessionID, pageParam, signal),
    initialPageParam: firstPage,
    getNextPageParam: result => result.next,
    gcTime: 0,
    retry: false,
  });
  const versions = history.data?.pages.flatMap(page => page.versions) ?? [];
  const data = graph.isError ? undefined : graph.data;
  const nodes = data?.graph?.nodes ?? [];
  const [everything, setEverything] = useState(false);
  const drawing = useMemo(() => (data?.graph ? drawGraph(data.graph, everything) : undefined), [data, everything]);
  const instanceCount = nodes.reduce((count, item) => count + item.instances.length, 0);
  const retired = !!selection && graph.error instanceof DiagramRequestError && graph.error.status === 404;
  const accessDenied = graph.error instanceof DiagramRequestError && [401, 403].includes(graph.error.status);
  if (accessDenied) return <p className="diagram-empty" role="status">Diagram access changed. Open the tab again to try again.</p>;
  return <section className="workspace-diagram" aria-label="Workspace diagram">
    <div className="diagram-heading">
      <div className="diagram-heading-title">
        <span className="diagram-title-icon"><GitBranch size={21} aria-hidden /></span>
        <div><h2>Workspace diagram</h2>{data?.status === 'ready' && <p>{instanceCount} {instanceCount === 1 ? 'resource instance' : 'resource instances'}
          {!!drawing?.folded && <> <span>·</span> {drawing.folded} shown as part of another resource</>}
          {!!drawing?.lookups && <> <span>·</span> {drawing.lookups} {drawing.lookups === 1 ? 'data source' : 'data sources'} not drawn</>}</p>}</div>
      </div>
      <div className="diagram-versions">
        <Select value={selection || latest} onValueChange={value => setSelection(value === latest ? '' : value)}>
          <SelectTrigger aria-label="State version" icon={<Clock3 aria-hidden />} className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={latest}>Latest{!selection && data?.version ? ` · v${data.version.number}` : ''}</SelectItem>
            {!!selection && !versions.some(version => version.id === selection) && <SelectItem value={selection}>
              {data?.version?.number === undefined ? 'Selected version' : `v${data.version.number}`}
            </SelectItem>}
            {versions.map(version => <SelectItem value={version.id} key={version.id}>
              v{version.number} · {new Date(version.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </SelectItem>)}
          </SelectContent>
        </Select>
        {history.hasNextPage && !history.isError && <Button size="sm" variant="ghost" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Load older</Button>}
        <Button size="icon" variant="ghost" className="border border-border" aria-label="Refresh state" title="Refresh state" onClick={() => {
          void graph.refetch();
          void queryClient.resetQueries({ queryKey: historyKey, exact: true });
        }}>
          <RefreshCw size={15} className={graph.isFetching ? 'motion-safe:animate-spin' : undefined} />
        </Button>
      </div>
    </div>
    {history.isError && <p className="diagram-inline-note" role="status">Saved-version history is unavailable. Use Refresh state to retry.</p>}
    {data?.status === 'ready' && data.graph && drawing && nodes.length > 0
      ? <DiagramCanvas key={sessionID + ':' + data.version?.id} graph={data.graph} drawing={drawing} everything={everything} setEverything={setEverything} />
      : <div className="diagram-empty" role="status">
          {graph.isPending ? <><Loader2 className="motion-safe:animate-spin" size={18} /> Loading saved state…</>
            : retired ? <><p>This saved version is unavailable.</p><Button variant="outline" onClick={() => setSelection('')}>Return to latest</Button></>
            : graph.isError ? <><p>{graph.error.message}</p><Button variant="outline" onClick={() => void graph.refetch()}>Retry</Button></>
            : data?.status && data.status !== 'ready' ? <><p>{statusText[data.status]}</p><Button variant="outline" onClick={showStates}>Open States</Button></>
            : 'This state has no resources.'}
        </div>}
  </section>;
});

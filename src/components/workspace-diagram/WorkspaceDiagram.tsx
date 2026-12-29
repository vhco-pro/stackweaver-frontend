// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowUpRight, Box, Clock3, Database, Focus, GitBranch, Layers3, Loader2,
  Maximize, Minus, Network, Plus, RefreshCw, Search, X,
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
import { relationshipPath, removeRedundantOrdering } from './layout';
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

type Point = { x: number; y: number };
type View = Point & { scale: number };

const statusText: Record<Exclude<DiagramStatus, 'ready'>, string> = {
  'no-state': 'Save a Terraform or OpenTofu state to see a diagram.',
  unverified: 'This state version could not be verified for Diagram. You can still view it in States.',
  'too-large': 'This state is too large to draw. Diagram draws states up to 32 MiB with up to 2,000 resource instances and 10,000 dependencies. You can still view it in States.',
  encrypted: 'This state is encrypted by OpenTofu. Diagram cannot decode it.',
  unsupported: 'This saved state format is unavailable in Diagram.',
};

const providerBrandIds: Record<string, string> = {
  azurerm: 'azure',
  azuread: 'microsoft-entra',
  google: 'google-cloud',
};

function ResourceIcon({ node }: { node: DiagramNode }) {
  const role = (node.type + ' ' + node.name).toLowerCase();
  const Icon = node.group ? Layers3
    : /database|postgres|mysql|redis|cache|sql/.test(role) ? Database
    : /subnet|network|gateway|vpc|router/.test(role) ? Network
    : node.mode === 'data' ? Search : Box;
  return <Icon size={17} aria-hidden />;
}

// Resources of different modules often share a name.
function NodeName({ node, fallback }: { node?: DiagramNode; fallback?: string }) {
  return <span className="diagram-name">{node?.name ?? fallback}{node?.module && <small>{node.module}</small>}</span>;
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
  const scale = Math.min(3, Math.max(0.18, view.scale * amount));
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

function DiagramCanvas({ graph }: { graph: DiagramGraph }) {
  const [selected, setSelected] = useState('');
  const [selectedInstance, setSelectedInstance] = useState('');
  const [focus, setFocus] = useState(false);
  const [showRedundant, setShowRedundant] = useState(false);
  const [ordering, setOrdering] = useState(true);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<View>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const canvas = useRef<HTMLDivElement>(null);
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

  const availableEdges = useMemo(() => graph.edges.filter(edge => ordering || edge.kind !== 'ordering'), [graph.edges, ordering]);
  const byID = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph.nodes]);
  const instanceToCard = useMemo(() => new Map(graph.nodes.flatMap(node => node.instances.map(instance => [instance, node.id] as const))), [graph.nodes]);
  const inspected = byID.get(selected);
  const links = useMemo(() => (graph.instanceEdges ?? []).filter(edge => ordering || edge.kind !== 'ordering'), [graph.instanceEdges, ordering]);
  const path = useMemo(() => {
    const members = inspected ? (selectedInstance ? [selectedInstance] : inspected.instances) : [];
    if (!graph.instanceEdges) return relationshipPath(graph.nodes, availableEdges, selected ? [selected] : []);
    const instances = relationshipPath([], links, members);
    const visible = new Set([...instances.visible].flatMap(id => instanceToCard.get(id) ?? []));
    for (const id of visible) {
      let parent = byID.get(id)?.parent;
      while (parent && !visible.has(parent)) {
        visible.add(parent);
        parent = byID.get(parent)?.parent;
      }
    }
    const key = (source: string, target: string, kind: string) => JSON.stringify([source, target, kind]);
    const pairs = new Set([...instances.relations].map(edge =>
      key(instanceToCard.get(edge.source) ?? '', instanceToCard.get(edge.target) ?? '', edge.kind)));
    return {
      visible,
      relations: new Set(availableEdges.filter(edge => pairs.has(key(edge.source, edge.target, edge.kind)))),
    };
  }, [availableEdges, byID, graph.instanceEdges, graph.nodes, inspected, instanceToCard, links, selected, selectedInstance]);
  const focusPath = focus ? path : undefined;
  const visibleGraph = useMemo(() => {
    const edges = focusPath ? availableEdges.filter(edge => focusPath.relations.has(edge)) : availableEdges;
    return {
      ...graph,
      nodes: focusPath ? graph.nodes.filter(node => focusPath.visible.has(node.id)) : graph.nodes,
      edges: showRedundant ? edges : removeRedundantOrdering(edges),
    };
  }, [graph, availableEdges, focusPath, showRedundant]);
  const { result, retry } = useDiagramLayout(visibleGraph);
  const layout = result?.layout;
  const matches = reducedSearch ? graph.nodes.filter(node =>
    [node.name, node.type, node.service ?? '', ...node.instances].some(value => value.toLowerCase().includes(reducedSearch))) : [];
  const matchesID = new Set(matches.map(node => node.id));
  const scale = layout ? Math.max(0.18, Math.min(1.13, (size.width - 26) / layout.width, (size.height - 44) / layout.height)) : 1;
  const transform = view ?? {
    scale,
    x: layout ? (size.width - layout.width * scale) / 2 : 0,
    y: layout ? (size.height - layout.height * scale) / 2 : 0,
  };
  const { x, y, scale: currentScale } = transform;
  useLayoutEffect(() => { viewRef.current = { x, y, scale: currentScale }; }, [x, y, currentScale]);

  function select(id: string, center: boolean) {
    setSelected(id);
    setSelectedInstance('');
    if (!center) return;
    const card = layout?.nodes.find(item => item.node.id === id);
    if (!card) { setView(undefined); return; }
    const targetScale = Math.max(transform.scale, 0.85);
    setView({ scale: targetScale, x: size.width / 2 - (card.x + card.width / 2) * targetScale,
      y: size.height / 2 - (card.y + card.height / 2) * targetScale });
  }

  function adjustZoom(amount: number) {
    setView(zoomAt(transform, { x: size.width / 2, y: size.height / 2 }, amount));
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

  const upstream = selectedInstance
    ? links.filter(edge => edge.target === selectedInstance).map(edge => instanceToCard.get(edge.source) ?? edge.source)
    : availableEdges.filter(edge => edge.target === selected).map(edge => edge.source);
  const downstream = selectedInstance
    ? links.filter(edge => edge.source === selectedInstance).map(edge => instanceToCard.get(edge.target) ?? edge.target)
    : availableEdges.filter(edge => edge.source === selected).map(edge => edge.target);
  function connections(label: string, ids: string[]) {
    const connected = [...new Set(ids)];
    if (!connected.length) return null;
    return <div className="diagram-detail-row">
      <h4>{label}</h4>
      <div className="diagram-connections">
        {connected.map(id => <button key={id} type="button" onClick={() => select(id, true)}>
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
            if (event.key === 'Enter' && matches.length) select(matches[0].id, true);
            if (event.key === 'Escape') setSearch('');
          }} />
        {reducedSearch && <div className="diagram-search-results">
          {matches.length ? matches.slice(0, 10).map(node => <button key={node.id} type="button"
            onClick={() => { select(node.id, true); setSearch(''); }}>
            <strong>{node.name}</strong><small>{[node.module, node.type].filter(Boolean).join(' · ')}</small>
          </button>) : <p>No matching resources</p>}
        </div>}
      </div>
      <div className="diagram-ordering">
        <Checkbox id="diagram-ordering" checked={ordering} onCheckedChange={checked => setOrdering(checked === true)} />
        <Label variant="choice" htmlFor="diagram-ordering">Terraform ordering</Label>
      </div>
      {ordering && <div className="diagram-ordering">
        <Checkbox id="diagram-redundant" checked={showRedundant} onCheckedChange={checked => {
          setShowRedundant(checked === true);
          setView(undefined);
        }} />
        <Label variant="choice" htmlFor="diagram-redundant">Redundant links</Label>
      </div>}
      {focus && <Button variant="outline" size="sm" onClick={() => { setFocus(false); setView(undefined); }}>Show all</Button>}
    </div>
    <div className="diagram-body">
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
          if (event.key === '0') setView(undefined);
        }}>
        {!layout && <div className="diagram-canvas-message" role="status">
          {result?.error ? <>{result.error}<Button variant="outline" size="sm" onClick={retry}>Retry layout</Button></>
            : <><Loader2 size={18} className="animate-spin" aria-hidden /> Arranging resources…</>}
        </div>}
        {layout && <div className="diagram-world" style={{ width: layout.width, height: layout.height,
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}>
          {layout.nodes.filter(item => item.container && (!focus || path.visible.has(item.node.id))).map(item => (
            <div key={item.node.id} className="diagram-container" style={{ left: item.x, top: item.y, width: item.width, height: item.height, zIndex: item.depth }} />
          ))}
          <svg className="diagram-lines" width={layout.width} height={layout.height} aria-hidden>
            <defs><marker id="diagram-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 z" /></marker></defs>
            {layout.edges.filter(item => (ordering || item.edge.kind === 'reference') && (!focus || path.relations.has(item.edge))).map(item => (
              <path key={item.id} d={item.path} data-kind={item.edge.kind}
                className={selected && !path.relations.has(item.edge) ? 'diagram-muted-edge' : undefined} markerEnd="url(#diagram-arrow)" />
            ))}
          </svg>
          {layout.nodes.filter(item => !focus || path.visible.has(item.node.id)).map(item => {
            const node = item.node;
            const dim = reducedSearch ? !matchesID.has(node.id) : !!selected && !path.visible.has(node.id);
            return <button type="button" key={node.id} className="diagram-node" title={node.instances.join(', ')}
              aria-label={[node.name, node.type, node.module].filter(Boolean).join(' · ')} aria-current={selected === node.id || undefined} data-dim={dim || undefined}
              data-group={node.group || undefined} data-mode={node.mode} data-address={node.instances[0]}
              onClick={() => select(node.id, false)}
              style={{ left: item.x + (item.container ? 12 : 0), top: item.y + (item.container ? 8 : 0), width: item.container ? Math.min(item.width - 24, 188) : item.width }}>
              <span className="diagram-node-icon"><ResourceIcon node={node} /></span>
              <span className="diagram-node-title"><strong>{node.name}</strong><small>{[node.module, node.service || node.type].filter(Boolean).join(' · ')}</small></span>
              {node.instances.length > 1 && <span className="diagram-node-count">{node.instances.length}</span>}
            </button>;
          })}
        </div>}
        <div className="diagram-zoom">
          <button type="button" onClick={() => adjustZoom(1 / 1.24)} aria-label="Zoom out"><Minus size={16} /></button>
          <span aria-label="Zoom level">{Math.round(transform.scale * 100)}%</span>
          <button type="button" onClick={() => adjustZoom(1.24)} aria-label="Zoom in"><Plus size={16} /></button>
          <button type="button" onClick={() => setView(undefined)} aria-label="Fit graph" title="Fit graph"><Maximize size={16} /></button>
        </div>
      </div>
      <aside className="diagram-inspector" aria-label="Resource inspector">
        {inspected ? <>
          <div className="diagram-detail-head">
            <span className="diagram-node-icon"><ResourceIcon node={inspected} /></span>
            <div><h3>{inspected.name}</h3><span>{inspected.service || inspected.type}</span></div>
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
          {connections('Depends on', upstream)}
          {connections('Depended on by', downstream)}
        </> : <>
          <div className="diagram-detail-head"><span className="diagram-node-icon"><Box size={17} /></span>
            <div><h3>Resource inspector</h3><span>Select a card to view its details.</span></div></div>
          <ul className="diagram-resource-list">{graph.nodes.map(node =>
            <li key={node.id}><button type="button" onClick={() => select(node.id, true)}><ResourceIcon node={node} /><NodeName node={node} /><ArrowDownRight size={14} aria-hidden /></button></li>)}</ul>
        </>}
      </aside>
    </div>
    <div className="diagram-legend"><span><i /> State reference</span><span><i className="diagram-dashed" /> Terraform ordering</span></div>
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
  const edges = data?.graph?.edges ?? [];
  const instanceCount = nodes.reduce((count, item) => count + item.instances.length, 0);
  const retired = !!selection && graph.error instanceof DiagramRequestError && graph.error.status === 404;
  const accessDenied = graph.error instanceof DiagramRequestError && [401, 403].includes(graph.error.status);
  if (accessDenied) return <p className="diagram-empty" role="status">Diagram access changed. Open the tab again to try again.</p>;
  return <section className="workspace-diagram" aria-label="Workspace diagram">
    <div className="diagram-heading">
      <div className="diagram-heading-title">
        <span className="diagram-title-icon"><GitBranch size={21} aria-hidden /></span>
        <div><h2>Workspace diagram</h2>{data?.status === 'ready' && <p>{instanceCount} {instanceCount === 1 ? 'resource instance' : 'resource instances'} <span>·</span> {edges.length} relationships</p>}</div>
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
          <RefreshCw size={15} className={graph.isFetching ? 'animate-spin' : undefined} />
        </Button>
      </div>
    </div>
    {history.isError && <p className="diagram-inline-note" role="status">Saved-version history is unavailable. Use Refresh state to retry.</p>}
    {data?.status === 'ready' && data.graph && nodes.length > 0
      ? <DiagramCanvas key={sessionID + ':' + data.version?.id} graph={data.graph} />
      : <div className="diagram-empty" role="status">
          {graph.isPending ? <><Loader2 className="animate-spin" size={18} /> Loading saved state…</>
            : retired ? <><p>This saved version is unavailable.</p><Button variant="outline" onClick={() => setSelection('')}>Return to latest</Button></>
            : graph.isError ? <><p>{graph.error.message}</p><Button variant="outline" onClick={() => void graph.refetch()}>Retry</Button></>
            : data?.status && data.status !== 'ready' ? <><p>{statusText[data.status]}</p><Button variant="outline" onClick={showStates}>Open States</Button></>
            : 'This state has no resources.'}
        </div>}
  </section>;
});

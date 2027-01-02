// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useCallback, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { arrangeGraph } from '@/lib/arrangeGraph';
import { textScale } from '@/lib/controlStyles';
import { cn } from '@/lib/utils';
import { CONDITION_WORDS, inRunOrder, startWords, strayLinks, type Graph, type Link } from './graph';
import { stepType } from './settings';

// Eight steps in a row fit beside the menu of a window 1440 pixels wide.
const CARD = { width: 118, height: 44 };
const WORD = { width: 54, height: 18 };
const SMALLEST = 0.8;

/** Each condition has its own kind of line beside its word, so colour is never all that tells them apart. */
const LINES: Record<string, { line: string; word: string; dash?: string }> = {
  on_success: { line: 'stroke-emerald-600 dark:stroke-emerald-400', word: 'text-emerald-700 dark:text-emerald-300' },
  on_failure: { line: 'stroke-red-600 dark:stroke-red-400', word: 'text-red-700 dark:text-red-300', dash: '7 4' },
  always: { line: 'stroke-slate-500 dark:stroke-slate-400', word: 'text-slate-600 dark:text-slate-300', dash: '2 4' },
};
const lineOf = (link: Link) => LINES[link.when] ?? LINES.always;

interface Arranged {
  width: number;
  height: number;
  steps: { key: string; x: number; y: number }[];
  links: { link: Link; path: string; head: string; word: { x: number; y: number } }[];
}

async function arrange(keys: string[], links: Link[], signal: AbortSignal): Promise<Arranged> {
  const { result, stop } = arrangeGraph({
    id: 'workflow',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.padding': '[top=12,left=8,bottom=12,right=8]',
      'elk.spacing.nodeNode': '14',
      // Every step that starts with the workflow stands in the first column, also one without links.
      'elk.separateConnectedComponents': 'false',
      'elk.spacing.edgeLabel': '2',
      'elk.layered.spacing.nodeNodeBetweenLayers': '5',
      'elk.layered.spacing.edgeNodeBetweenLayers': '5',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.edgeLabels.inline': 'true',
    },
    children: keys.map((id) => ({ id, ...CARD })),
    edges: links.map((link, place) => ({
      id: String(place), sources: [link.from], targets: [link.to],
      labels: [{ id: `word-${place}`, text: link.when, ...WORD, layoutOptions: { 'elk.edgeLabels.placement': 'CENTER' } }],
    })),
  });
  signal.addEventListener('abort', stop);
  try {
    const root = await result;
    return {
      width: root.width ?? 0,
      height: root.height ?? 0,
      steps: (root.children ?? []).map((box) => ({ key: box.id, x: box.x ?? 0, y: box.y ?? 0 })),
      links: (root.edges ?? []).flatMap((edge) => {
        const section = edge.sections?.[0];
        const label = edge.labels?.[0];
        if (!section) return [];
        const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
        const { x, y } = section.endPoint;
        return [{
          link: links[Number(edge.id)],
          path: `M ${points.map((point) => `${point.x} ${point.y}`).join(' L ')}`,
          head: `M ${x - 6} ${y - 4} L ${x} ${y} L ${x - 6} ${y + 4}`,
          word: { x: label?.x ?? 0, y: label?.y ?? 0 },
        }];
      }),
    };
  } finally {
    stop();
  }
}

/** The workflow from left to right. It takes at most a third of the window and scrolls inside that. */
export function WorkflowPicture({ graph, marked, onOpen }: { graph: Graph; marked: Set<string>; onOpen: (key: string) => void }) {
  const keys = inRunOrder(graph).map((step) => step.key);
  // A link to a step that is not there cannot be arranged, and nothing else would be either.
  const strays = strayLinks(graph);
  const drawn = graph.links.filter((link) => !strays.includes(link));
  const { data, isError } = useQuery({
    queryKey: ['workflow-picture', keys, drawn],
    queryFn: ({ signal }) => arrange(keys, drawn, signal),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const [width, setWidth] = useState(0);
  const measure = useCallback((element: HTMLDivElement) => {
    const observer = new ResizeObserver(() => { setWidth(element.clientWidth); });
    observer.observe(element);
    return () => { observer.disconnect(); };
  }, []);

  // Where the picture goes on outside its frame, which then fades at that side.
  const [more, setMore] = useState('');
  const look = (frame: HTMLElement) => {
    const { scrollLeft: left, scrollTop: top, clientWidth, clientHeight, scrollWidth, scrollHeight } = frame;
    setMore([left > 1 && 'left', left + clientWidth < scrollWidth - 1 && 'right', top > 1 && 'top', top + clientHeight < scrollHeight - 1 && 'bottom'].filter(Boolean).join(' '));
  };
  // A large workflow opens on its first step, and not on an empty corner.
  const openOnStart = useCallback((canvas: HTMLDivElement) => {
    const frame = canvas.parentElement!;
    frame.scrollTop = Number(canvas.dataset.start);
    const observer = new ResizeObserver(() => { look(frame); });
    observer.observe(canvas);
    observer.observe(frame);
    return () => { observer.disconnect(); };
  }, []);

  if (isError) return <p className="text-sm text-muted-foreground">The picture could not be drawn. The list shows every step.</p>;
  const scale = data && width ? Math.max(SMALLEST, Math.min(1, width / data.width, window.innerHeight / 3 / data.height)) : 1;
  const byKey = new Map(graph.steps.map((step) => [step.key, step]));
  // While a change is arranged, the earlier picture is shown without what is gone.
  const links = data?.links.filter(({ link }) => byKey.has(link.from) && byKey.has(link.to)) ?? [];
  // The first step stands below the part of the frame that fades.
  const start = (data?.steps.find((step) => step.key === keys[0])?.y ?? 0) * scale - 44;
  const fade = (side: string, from: string, to: string) =>
    `linear-gradient(to ${side}, ${more.includes(from) ? 'transparent' : 'black'}, black 40px, black calc(100% - 40px), ${more.includes(to) ? 'transparent' : 'black'})`;
  return (
    <Surface variant="glass" as="section" aria-label="Picture of the workflow" className="overflow-hidden" data-workflow-picture>
      <div
        ref={measure}
        className="max-h-[calc(33vh-2px)] overflow-auto"
        onScroll={(event) => { look(event.currentTarget); }}
        style={{ maskImage: `${fade('right', 'left', 'right')}, ${fade('bottom', 'top', 'bottom')}`, maskComposite: 'intersect' }}
      >
        {!data ? <Skeleton className="m-3 h-20 rounded-xl" /> : (
          <div ref={openOnStart} data-start={start} style={{ width: data.width * scale, height: data.height * scale }}>
            <div className="relative origin-top-left" style={{ width: data.width, height: data.height, transform: `scale(${scale})` }}>
              <svg aria-hidden="true" width={data.width} height={data.height} className="absolute inset-0 fill-none">
                {links.map(({ link, path, head }, place) => (
                  <g key={place} className={lineOf(link).line} strokeWidth={1.5}>
                    <path d={path} strokeDasharray={lineOf(link).dash} />
                    <path d={head} />
                  </g>
                ))}
              </svg>
              {links.map(({ link, word }, place) => (
                <span
                  key={place}
                  aria-hidden="true"
                  className={cn('absolute flex items-center justify-center rounded-sm bg-white text-xs font-medium dark:bg-slate-900', lineOf(link).word)}
                  style={{ left: word.x, top: word.y, ...WORD }}
                >
                  {CONDITION_WORDS[link.when] ?? link.when}
                </span>
              ))}
              {data.steps.map(({ key, x, y }) => {
                const step = byKey.get(key);
                if (!step) return null;
                const { icon: Icon, word } = stepType(step.type);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => { onOpen(key); }}
                    title={step.name}
                    aria-label={`${step.name || 'Step without a name'}, ${word}. ${startWords(graph, step)}`}
                    className={cn(
                      'absolute flex items-center gap-1.5 rounded-lg border bg-white px-2 text-left font-medium text-slate-900 transition-colors duration-150',
                      'hover:border-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-slate-900 dark:text-slate-100 dark:hover:border-violet-400',
                      marked.has(key) ? 'border-red-600 dark:border-red-400' : 'border-slate-300 dark:border-white/20',
                      textScale.bodySm,
                    )}
                    style={{ left: x, top: y, ...CARD }}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="line-clamp-2 min-w-0 break-words leading-tight">{step.name || 'No name yet'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Surface>
  );
}

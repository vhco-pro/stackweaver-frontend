// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useEffect, useState } from 'react';
import type { DiagramGraph } from '@/api/workspaceDiagram';
import { startLayout, type DiagramLayout } from '../layout';

export function useDiagramLayout(graph: DiagramGraph) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; graph: DiagramGraph; layout?: DiagramLayout; error?: string }>();
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    let stop: (() => void) | undefined;
    function fail() {
      if (!current) return;
      current = false;
      stop?.();
      setResult({ attempt, graph, error: 'The graph could not be arranged.' });
    }
    try {
      const job = startLayout(graph);
      stop = job.stop;
      // Only catches a stuck layout: the largest graph allowed takes many seconds on a slow machine.
      timer = setTimeout(fail, 45000);
      void job.result.then(layout => {
        if (current) setResult({ attempt, graph, layout });
      }, fail).finally(() => {
        clearTimeout(timer);
        stop?.();
      });
    } catch {
      queueMicrotask(fail);
    }
    return () => {
      current = false;
      clearTimeout(timer);
      stop?.();
    };
  }, [graph, attempt]);
  return {
    result: result?.attempt === attempt && result.graph === graph ? result : undefined,
    retry: () => setAttempt(value => value + 1),
  };
}

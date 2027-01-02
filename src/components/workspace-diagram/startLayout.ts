// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { arrangeGraph } from '@/lib/arrangeGraph';
import { graphInput, projectLayout, type DrawnGraph } from './layout';

/** Arranges the diagram of a workspace. */
export function startLayout(graph: DrawnGraph) {
  const { result, stop } = arrangeGraph(graphInput(graph));
  return { result: result.then(arranged => projectLayout(arranged, graph)), stop };
}

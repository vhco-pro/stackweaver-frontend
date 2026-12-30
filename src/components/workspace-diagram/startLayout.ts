// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import ELK from 'elkjs/lib/elk-api.js';
import workerURL from 'elkjs/lib/elk-worker.min.js?url';
import { graphInput, projectLayout, type DrawnGraph } from './layout';

/** Arranges the graph in a worker, so that a large one does not block the page. */
export function startLayout(graph: DrawnGraph) {
  const worker = new Worker(workerURL);
  const elk = new ELK({ workerFactory: () => worker });
  return {
    result: elk.layout(graphInput(graph)).then(result => projectLayout(result, graph)),
    stop: () => worker.terminate(),
  };
}

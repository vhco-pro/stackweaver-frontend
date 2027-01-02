// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import ELK, { type ElkNode } from 'elkjs/lib/elk-api.js';
import workerURL from 'elkjs/lib/elk-worker.min.js?url';

/** Arranges a graph in a worker, so that a large one does not block the page. */
export function arrangeGraph(input: ElkNode) {
  const worker = new Worker(workerURL);
  const elk = new ELK({ workerFactory: () => worker });
  return { result: elk.layout(input), stop: () => worker.terminate() };
}

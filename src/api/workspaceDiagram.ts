// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { config } from '@/config';
import { csrfHeaders, isAuthenticationRequired, reportAuthenticationRequired } from '@/lib/zitadel';

export interface DiagramNode {
  id: string;
  name: string;
  type: string;
  /** The type in words. */
  label: string;
  /** The path of the type's icon in the resource mappings. */
  icon?: string;
  mode: string;
  module?: string;
  provider: string;
  service?: string;
  category?: string;
  parent?: string;
  group?: boolean;
  /** A data source with nothing managed in it or on it. The default view leaves it out. */
  lookup?: boolean;
  /** The card of the resource this one only adds to or connects. */
  partOf?: string;
  instances: string[];
}

/** Points from a resource to what it uses. */
export interface DiagramEdge {
  source: string;
  target: string;
  kind: 'reference' | 'ordering';
  scope?: 'configuration';
  /** A link the default view leaves out, because the drawn links and boxes already lead there. */
  implied?: boolean;
}

export interface DiagramGraph {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  instanceEdges: DiagramEdge[];
}

export interface DiagramVersion {
  id: string;
  number: number;
  createdAt: string;
}

export type DiagramStatus = 'ready' | 'no-state' | 'unverified' | 'too-large' | 'encrypted' | 'unsupported';

interface DiagramResponse {
  status: DiagramStatus;
  scope?: string;
  version?: DiagramVersion;
  graph?: DiagramGraph;
}

export class DiagramRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send(path: string, request: AbortSignal): Promise<Response> {
  const response = await fetch(config.apiUrl + path, {
    credentials: 'include',
    headers: csrfHeaders,
    cache: 'no-store',
    signal: request,
  });
  if (!response.ok) {
    const doc: unknown = await response.json().catch(() => null);
    request.throwIfAborted();
    if (response.status === 401 && isAuthenticationRequired(doc)) reportAuthenticationRequired();
    const failure = (doc as { errors?: { detail?: string; title?: string }[] } | null)?.errors?.[0];
    throw new DiagramRequestError(response.status, failure?.detail || failure?.title || 'Diagram is unavailable');
  }
  return response;
}

async function diagramRequest<T>(path: string, signal: AbortSignal, timeout = 12000): Promise<T> {
  // Not AbortSignal.any: the app's oldest supported browsers do not have it.
  const request = new AbortController();
  const abort = () => request.abort(signal.reason);
  signal.addEventListener('abort', abort);
  if (signal.aborted) abort();
  const timer = setTimeout(() => request.abort(new DOMException('The request timed out.', 'TimeoutError')), timeout);
  try {
    const response = await send(path, request.signal);
    const doc: unknown = await response.json().catch(() => null);
    request.signal.throwIfAborted();
    if (!doc || typeof doc !== 'object') throw new Error('Diagram response is unavailable');
    return doc as T;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

const workspacePath = (id: string) => '/workspaces/' + encodeURIComponent(id);

async function available(id: string, session: string, signal: AbortSignal) {
  const confirmedAt = Date.now();
  try {
    const doc = await diagramRequest<{ meta: { available: boolean; scope?: string } }>(
      workspacePath(id) + '/diagram-availability', signal, 3000);
    return { available: doc.meta?.available === true && doc.meta.scope === session, confirmedAt };
  } catch (error) {
    if (error instanceof DiagramRequestError && (error.status === 403 || error.status === 404)) {
      return { available: false, confirmedAt };
    }
    throw error;
  }
}

export interface DiagramPage {
  page: number;
  anchor?: string;
  before?: string;
}

export const workspaceDiagramApi = {
  available,
  async graph(id: string, session: string, selected: string, signal: AbortSignal) {
    const query = selected ? '?' + new URLSearchParams({ version: selected }).toString() : '';
    const doc = await diagramRequest<{ meta: DiagramResponse }>(workspacePath(id) + '/diagram' + query, signal);
    if (doc.meta.scope !== session || !(await available(id, session, signal)).available) {
      throw new DiagramRequestError(403, 'Diagram access changed. Open the tab again to try again.');
    }
    return doc.meta;
  },
  async versions(id: string, session: string, cursor: DiagramPage, signal: AbortSignal) {
    const query = new URLSearchParams({ 'page[number]': String(cursor.page), 'page[size]': '20', view: 'diagram' });
    if (cursor.anchor) query.set('anchor', cursor.anchor);
    if (cursor.before) query.set('before', cursor.before);
    const doc = await diagramRequest<{
      data: { id: string; attributes: { 'state-version': number; 'created-at': string } }[];
      meta: { scope?: string; anchor?: string; before?: string; pagination: { 'next-page': number | null } };
    }>(workspacePath(id) + '/state-versions?' + query.toString(), signal);
    if (doc.meta.scope !== session) throw new DiagramRequestError(403, 'Diagram access changed.');
    const next = doc.meta.pagination['next-page'];
    return {
      versions: doc.data.map(row => ({ id: row.id, number: row.attributes['state-version'], createdAt: row.attributes['created-at'] })),
      next: next === null ? undefined : { page: next, anchor: doc.meta.anchor, before: doc.meta.before },
    };
  },
};

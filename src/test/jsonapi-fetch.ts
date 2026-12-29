// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// A fetch stub that answers JSON:API documents by route, so a page test exercises the real API
// client (its document parsing included) rather than a mock of the client's return values.

import { vi } from 'vitest';

export interface StubbedResponse {
  status?: number;
  body?: unknown;
}

/** One request the page made: its method, its path below /api/v2 and its parsed body. */
export interface SentRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

/**
 * Routes are keyed `METHOD /path` with the path below the API base (`GET /settings/sessions`).
 * A route answers a fixed response or a function of the request body. An unrouted request
 * answers 404 with a JSON:API error document, so a call the test did not expect fails loudly.
 */
export type Routes = Record<string, StubbedResponse | ((body: unknown, query: URLSearchParams) => StubbedResponse)>;

/** Stubs the global fetch with the routes and returns the requests made so far, in order. */
export function stubJsonApiFetch(routes: Routes): () => SentRequest[] {
  const requests: SentRequest[] = [];
  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href);
    const request: SentRequest = {
      method: (init?.method ?? 'GET').toUpperCase(),
      query: url.searchParams,
      path: url.pathname.replace(/^.*\/api\/v2/, ''),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    requests.push(request);
    const key = `${request.method} ${request.path}`;
    const route = routes[key];
    const answer: StubbedResponse =
      route === undefined
        ? { status: 404, body: { errors: [{ status: '404', title: 'Not Found', detail: `no route for ${key}` }] } }
        : typeof route === 'function'
          ? route(request.body, url.searchParams)
          : route;
    const status = answer.status ?? 200;
    return Promise.resolve(
      new Response(status === 204 || answer.body === undefined ? null : JSON.stringify(answer.body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return () => [...requests];
}

/** The requests sent to one `METHOD /path`. */
export function requestsTo(sent: SentRequest[], route: string): SentRequest[] {
  return sent.filter((r) => `${r.method} ${r.path}` === route);
}

/** A collection that honors page[number] and page[size] and reports its full pagination. */
export function pagedRoute<T>(items: T[], defaultSize = 20) {
  return (_body: unknown, query: URLSearchParams): StubbedResponse => {
    const page = Number(query.get('page[number]') ?? 1);
    const size = Number(query.get('page[size]') ?? defaultSize);
    const pages = Math.ceil(items.length / size);
    return { body: {
      data: items.slice((page - 1) * size, page * size),
      meta: { pagination: {
        'current-page': page, 'page-size': size, 'prev-page': page > 1 ? page - 1 : null,
        'next-page': page < pages ? page + 1 : null, 'total-pages': pages, 'total-count': items.length,
      } },
    } };
  };
}

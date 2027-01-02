// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { JsonApiListResponse, JsonApiResource } from '@/utils/jsonapi';

/**
 * Walk every server page of a JSON:API list endpoint and return the complete item set.
 *
 * A caller that fetches one response and renders it shows only the first page, silently - no
 * error, nothing in the console. This helper assembles all of them (page size 100), so the
 * caller can search/filter across the full set and window the display with its own pager.
 *
 * `total` comes from the server's `total-count` when the block states one, and is the assembled
 * length otherwise.
 *
 * ## The contract this relies on
 *
 * Every JSON:API collection under `/api/v2` states its size in `meta.pagination`, with the six
 * members #756 standardised - `current-page`, `page-size`, `prev-page`, `next-page`,
 * `total-pages`, `total-count`. `TestEveryCollectionStatesItsPagination` (backend) fails if a
 * collection arrives without it.
 *
 * The one member every block states honestly is `next-page`, so that is the member this helper
 * follows, until it is null. A collection the server counts itself states the totals too; a
 * provider pass-through listing (the VCS repositories, projects and branches) cannot, because the
 * provider reports no total, so its `total-pages` and `total-count` are null and its `next-page`
 * is set exactly when the page came back full (#858). Reading `total-pages` would read such a
 * listing as one page.
 *
 * Page *size* is not part of the contract and is not uniform. Collections that genuinely
 * paginate honour `page[size]`; those the handler materialises in full ignore it and answer with
 * one page holding everything and a null `next-page`. Both are honest, and this helper handles
 * both without knowing which it is talking to.
 *
 * A response without a block is read as one page, and a `next-page` that does not move past the
 * page just read ends the walk rather than looping on it.
 *
 * A row deleted during the walk moves the rows behind it forward, past a page that was already
 * read. A `total-count` below that of an earlier page shows it, and the walk then starts over at
 * once, one time. A collection that shrinks again keeps what the second walk found.
 *
 * `onMeta`, when given, receives each page's `meta`, for a caller that reads more of it than the
 * pagination block (the schedule list's `schedule-types`, #1112).
 */
export async function fetchAllPages<T extends JsonApiResource>(
  fetchPage: (page: number, pageSize: number) => Promise<JsonApiListResponse<T>>,
  onMeta?: (meta: JsonApiListResponse<T>['meta']) => void,
): Promise<{ items: T[]; total: number }> {
  const pageSize = 100;
  const items = new Map<string, T>();
  let total: number | null = null;
  let largest = 0;
  let restarted = false;
  let page: number | null = 1;
  while (page !== null) {
    const res = await fetchPage(page, pageSize);
    onMeta?.(res.meta);
    const block = res.meta?.pagination;
    const stated = block?.['total-count'] ?? null;
    if (stated !== null && stated < largest && !restarted) {
      restarted = true;
      items.clear();
      page = 1;
      continue;
    }
    const rows = res.data ?? [];
    const before = items.size;
    for (const item of rows) items.set(`${item.type}:${item.id}`, item);
    if (page === 1) total = stated;
    largest = Math.max(largest, stated ?? 0);
    const next = block?.['next-page'] ?? null;
    // A page with only rows already read is the last: the server repeats itself.
    const repeated = rows.length > 0 && items.size === before;
    page = next !== null && next > page && !repeated ? next : null;
  }
  return { items: [...items.values()], total: total ?? items.size };
}

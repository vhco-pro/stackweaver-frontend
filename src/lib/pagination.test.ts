// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// fetchAllPages walks a collection by its `next-page` member. A collection the server counts
// itself states every member of the block; a provider pass-through listing (the VCS repositories,
// projects and branches) states `next-page` and leaves `total-pages` and `total-count` null,
// because the provider reports no total. Both must come back whole.

import { describe, expect, it, vi } from 'vitest';
import type { JsonApiListResponse, JsonApiResource } from '@/utils/jsonapi';
import { fetchAllPages } from './pagination';

type Block = NonNullable<NonNullable<JsonApiListResponse['meta']>['pagination']>;

function rows(from: number, n: number): JsonApiResource[] {
  return Array.from({ length: n }, (_, i) => ({ id: String(from + i), type: 'things', attributes: {} }));
}

function page(data: JsonApiResource[], pagination: Block): JsonApiListResponse {
  return { data, meta: { pagination } };
}

// The block NewProviderPageMeta writes: totals null, next-page set only when the page was full.
function providerBlock(current: number, size: number, next: number | null): Block {
  return {
    'current-page': current,
    'page-size': size,
    'prev-page': current > 1 ? current - 1 : null,
    'next-page': next,
    'total-pages': null,
    'total-count': null,
  };
}

// The block NewPaginationMeta writes: every member stated.
function countedBlock(current: number, size: number, totalCount: number): Block {
  const totalPages = Math.max(1, Math.ceil(totalCount / size));
  return {
    'current-page': current,
    'page-size': size,
    'prev-page': current > 1 ? current - 1 : null,
    'next-page': current < totalPages ? current + 1 : null,
    'total-pages': totalPages,
    'total-count': totalCount,
  };
}

describe('fetchAllPages', () => {
  it('follows next-page through a provider listing whose totals are null', async () => {
    const pages: Record<number, JsonApiListResponse> = {
      1: page(rows(0, 100), providerBlock(1, 100, 2)),
      2: page(rows(100, 100), providerBlock(2, 100, 3)),
      3: page(rows(200, 7), providerBlock(3, 100, null)),
    };
    const fetchPage = vi.fn((n: number) => Promise.resolve(pages[n]));

    const { items, total } = await fetchAllPages(fetchPage);

    expect(fetchPage.mock.calls.map(([n]) => n)).toEqual([1, 2, 3]);
    expect(items).toHaveLength(207);
    expect(items[206].id).toBe('206');
    // No total-count to read, so the total is what was assembled.
    expect(total).toBe(207);
  });

  it('stops after a provider page whose next-page is null', async () => {
    const fetchPage = vi.fn(() => Promise.resolve(page(rows(0, 3), providerBlock(1, 100, null))));

    const { items, total } = await fetchAllPages(fetchPage);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(3);
    expect(total).toBe(3);
  });

  it('follows next-page through a counted collection and reports its total-count', async () => {
    const pages: Record<number, JsonApiListResponse> = {
      1: page(rows(0, 100), countedBlock(1, 100, 150)),
      2: page(rows(100, 50), countedBlock(2, 100, 150)),
    };
    const fetchPage = vi.fn((n: number) => Promise.resolve(pages[n]));

    const { items, total } = await fetchAllPages(fetchPage);

    expect(fetchPage.mock.calls.map(([n]) => n)).toEqual([1, 2]);
    expect(items).toHaveLength(150);
    expect(total).toBe(150);
  });

  it('reads one page from a collection the handler materialises in full', async () => {
    // NewFullPageMeta: one page holding everything, page-size the row count, next-page null.
    const fetchPage = vi.fn(() => Promise.resolve(page(rows(0, 240), countedBlock(1, 240, 240))));

    const { items, total } = await fetchAllPages(fetchPage);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(240);
    expect(total).toBe(240);
  });

  it('reads one page when the response carries no pagination block', async () => {
    const fetchPage = vi.fn(() => Promise.resolve({ data: rows(0, 4) } as JsonApiListResponse));

    const { items, total } = await fetchAllPages(fetchPage);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(4);
    expect(total).toBe(4);
  });

  it('stops at a page with only rows it already has', async () => {
    const fetchPage = vi.fn((n: number) => Promise.resolve(page(rows(0, 100), providerBlock(n, 100, n + 1))));

    const { items } = await fetchAllPages(fetchPage);

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(items).toHaveLength(100);
  });

  it('goes on past an empty page that names a next one', async () => {
    const fetchPage = vi.fn((p: number) => Promise.resolve(page(p === 1 ? [] : rows(0, 1), countedBlock(p, 100, 101))));

    const { items } = await fetchAllPages(fetchPage);

    expect(items).toHaveLength(1);
  });

  it('stops when next-page does not advance', async () => {
    // Every page names page 2 as the next: from page 2 that is the page just read, and following
    // it would loop forever.
    const fetchPage = vi.fn((n: number) => Promise.resolve(page(rows(n * 10, 10), providerBlock(n, 10, 2))));

    const { items } = await fetchAllPages(fetchPage);

    expect(fetchPage.mock.calls.map(([n]) => n)).toEqual([1, 2]);
    expect(items).toHaveLength(20);
  });

  // #1112: a caller that reads a collection's meta, such as the schedule list's schedule-types, gets
  // every page's meta while the pages are assembled.
  it('hands each page\'s meta to the meta callback', async () => {
    const metas: unknown[] = [];
    const fetchPage = vi.fn((n: number) => Promise.resolve(page(rows(n * 100, n === 1 ? 100 : 20), countedBlock(n, 100, 120))));

    await fetchAllPages(fetchPage, (meta) => { metas.push(meta); });

    expect(metas).toEqual([{ pagination: countedBlock(1, 100, 120) }, { pagination: countedBlock(2, 100, 120) }]);
  });

  it('walks again when a deletion moved a row to a page already read', async () => {
    let stored = rows(0, 5);
    const fetchPage = vi.fn((p: number) => {
      const res = page(stored.slice((p - 1) * 3, p * 3), countedBlock(p, 3, stored.length));
      if (fetchPage.mock.calls.length === 1) stored = stored.slice(1);
      return Promise.resolve(res);
    });
    const { items, total } = await fetchAllPages(fetchPage);
    expect(items.map((item) => item.id)).toEqual(['1', '2', '3', '4']);
    expect(total).toBe(4);
  });

  it('starts again at the page that shows the deletion, without reading the rest first', async () => {
    let first = true;
    const fetchPage = vi.fn((p: number) => {
      const count = first && p === 1 ? 12 : 11;
      if (p === 2) first = false;
      return Promise.resolve(page(rows((p - 1) * 3, 3), countedBlock(p, 3, count)));
    });
    await fetchAllPages(fetchPage);
    expect(fetchPage.mock.calls.map(([p]) => p)).toEqual([1, 2, 1, 2, 3, 4]);
  });

  it('walks a collection that keeps shrinking twice at most', async () => {
    let count = 20;
    const fetchPage = vi.fn((p: number) => Promise.resolve(page(rows(p * 3, 3), { ...countedBlock(p, 3, count--), 'next-page': p === 1 ? 2 : null })));
    await fetchAllPages(fetchPage);
    expect(fetchPage.mock.calls.map(([p]) => p)).toEqual([1, 2, 1, 2]);
  });

  it('keeps one copy when an insertion moves a row onto the next page', async () => {
    const fetchPage = vi.fn((p: number) => Promise.resolve(page(rows(p === 1 ? 0 : 2, 3), countedBlock(p, 3, 5))));
    const { items } = await fetchAllPages(fetchPage);
    expect(items.map((item) => item.id)).toEqual(['0', '1', '2', '3', '4']);
  });
});

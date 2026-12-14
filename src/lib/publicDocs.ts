// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** The public documentation. The product serves no docs of its own (#1143). */
export const PUBLIC_DOCS_URL = 'https://stackweaver.sh/docs';

/** A guide on the public docs site, from its path under /docs (for example `user-guides/sso`). */
export function publicDocsUrl(path: string): string {
  return `${PUBLIC_DOCS_URL}/${path.replace(/^\/+/, '')}`;
}

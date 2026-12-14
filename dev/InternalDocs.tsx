// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
//
// The internal docs at /internal-docs, a development-only view of docs/internal/ (#1143). appRoutes
// registers these routes only when import.meta.env.DEV is true and loads this module lazily, so a
// production bundle holds neither these components nor the vhcopress viewer.
import { DocsIndex, DocsViewer, type DocsCollection } from 'vhcopress/viewer';
import DevDocsPrototype from './DevDocsPrototype';

/** docs/internal/, built by scripts/build-docs-index.js through vhcopress into frontend/public. */
const internalDocs: DocsCollection = {
  id: 'internal', docsBase: '/internal-docs', indexFile: '/internal-docs-index.json', searchIndexFile: '/internal-docs-search-index.json',
  title: 'Internal documentation', description: 'Browse engineering plans, investigations, guidelines, and operational knowledge.',
  statusFilter: true, statusStorageKey: 'internal-docs-hide-completed',
  sidebar: { icons: true, labels: 'names', sections: false },
  brandLogos: 'all',
};

export function InternalDocsIndex() {
  return <DocsIndex collection={internalDocs} />;
}

/** Saved HTML pages open in the development preview; everything else is a vhcopress page. */
export function InternalDocsViewer() {
  return <DocsViewer collection={internalDocs} renderPath={docPath => /\.html$/i.test(docPath) ? <DevDocsPrototype docPath={docPath} docsBase={internalDocs.docsBase} /> : undefined} />;
}

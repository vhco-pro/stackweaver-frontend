// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
// After `vite build`: the base-aware app shell and the nginx files the product image installs (#1143).
//
//   dist/app-shell.html            index.html with <base href="__SW_BASE_PATH__/">; nginx fills the mount
//   .app-build/app-routes.conf     one location for every route appRoutes.tsx declares, serving the shell,
//                                  so a path the product does not route answers 404
//   .app-build/public-site-settings.conf  the default settings: no base path (a mounted deployment
//                                  replaces this file with its own)
//
// Routes are read from the JSX declarations without importing appRoutes or running providers.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(frontend, 'dist');
const out = join(frontend, '.app-build');

const index = readFileSync(join(dist, 'index.html'), 'utf8');
if (!index.includes('<head>')) throw new Error('dist/index.html has no <head>');
writeFileSync(join(dist, 'app-shell.html'), index.replace('<head>', '<head>\n<base href="__SW_BASE_PATH__/">'));

const source = ts.createSourceFile('appRoutes.tsx', readFileSync(join(frontend, 'src/appRoutes.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const routes = [];
const visit = node => {
  if (ts.isJsxAttribute(node) && node.name.text === 'path' && node.initializer && ts.isStringLiteral(node.initializer)) routes.push(node.initializer.text);
  ts.forEachChild(node, visit);
};
visit(source);
// `/` has its own location; the internal docs and the `/dev/` pages are development-only, so the image
// answers them 404; `*` is the not-found route, which nginx answers with a 404 status.
const reserved = new Set(['/', '/internal-docs', '/internal-docs/*', '*']);
const patterns = routes.filter(path => !reserved.has(path) && !path.startsWith('/dev/')).map(path => {
  const wildcard = path.endsWith('/*');
  const value = wildcard ? path.slice(0, -2) : path;
  const pattern = value.split('/').map(segment => segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/');
  return pattern + (wildcard ? '(?:/.*)?' : '');
});
if (!patterns.length) throw new Error('no routes found in src/appRoutes.tsx');

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'app-routes.conf'), `# Derived from the route declarations in src/appRoutes.tsx by scripts/build-app-shell.mjs.\nlocation ~ ^(?:${[...new Set(patterns)].join('|')})/?$ {\n    try_files /app-shell.html =404;\n}\n`);
writeFileSync(join(out, 'public-site-settings.conf'), '# Default deployment settings: served at the root. A mounted deployment replaces this file.\nset $sw_base_path "";\n');
console.log(`App shell: ${new Set(patterns).size} route patterns.`);

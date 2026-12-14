#!/usr/bin/env node
// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
// The product frontend image holds the platform and nothing of the public site (#1143, AC-06).
//
//   node frontend/tests/verify-product-image.mjs image <image>
//       docker create + export; fails on any public or internal docs output under /usr/share/nginx/html
//   node frontend/tests/verify-product-image.mjs bundle <frontend dir> [--base-gzip <bytes>]
//       a production build of that frontend tree (the monorepo's frontend/ or the satellite tree);
//       fails when any chunk, entry or lazy, holds a module under @scalar/, minisearch or
//       vhcopress/viewer, when a chunk has no attribution, or when the initial static graph's gzip
//       size is larger than --base-gzip (measured at PR 2's base the same way)
//   node frontend/tests/verify-product-image.mjs package <package.json>
//       fails when @scalar/api-reference-react or minisearch is a dependency
//
// The orchestrator runs these on the two builds AC-06 names; T47 records the results.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { initialGraph } = require('../../scripts/check-bundle-split.js');

const HTML_ROOT = 'usr/share/nginx/html';
/** Public site and docs output a product image must not hold, as AC-06 lists it. */
const DENIED = [
  /^_site(?:\/|$)/, /^blog(?:\/|$)/, /^docs(?:\/|$)/,
  /^docs-index\.json$/, /^docs-search-index\.json$/, /^docs-capabilities\.json$/, /^docs-redirects\.json$/,
  /^public-pages\.json$/, /^sitemap\.xml$/,
  /^internal-docs(?:[-/.]|$)/,
];
/** Modules no chunk may contain: the API reference, docs search and the docs viewer. */
const FORBIDDEN_MODULES = [/(?:^|\/)node_modules\/@scalar\//, /(?:^|\/)node_modules\/minisearch\//, /(?:^|\/)node_modules\/vhcopress\/(?:dist\/)?viewer\//];
const FORBIDDEN_DEPENDENCIES = ['@scalar/api-reference-react', 'minisearch'];

/** Every path of the image's web root, from its exported filesystem. */
export function imagePaths(image) {
  const id = execFileSync('docker', ['create', image], { encoding: 'utf8' }).trim();
  try {
    const listing = execFileSync('sh', ['-c', `docker export "${id}" | tar -t`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return listing.split('\n').filter(entry => entry.startsWith(HTML_ROOT + '/')).map(entry => entry.slice(HTML_ROOT.length + 1).replace(/\/$/, '')).filter(Boolean);
  } finally {
    execFileSync('docker', ['rm', '--force', id], { stdio: 'ignore' });
  }
}

export function checkImagePaths(paths) {
  return paths.filter(entry => DENIED.some(pattern => pattern.test(entry))).map(entry => `the image holds ${HTML_ROOT}/${entry}`);
}

export function checkPackage(pkg) {
  const errors = [];
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of FORBIDDEN_DEPENDENCIES) if (pkg[field]?.[name]) errors.push(`package.json ${field} names ${name}`);
  }
  return errors;
}

/**
 * Chunk attribution from the build itself: Rollup reports the modules each chunk holds, which is
 * authoritative even for a small re-export chunk it emits without a source map. A facade chunk that only
 * re-exports another chunk's code is attributed to the module it fronts (facadeModuleId). A chunk
 * holding only virtual modules (ids starting with NUL, the runtime helpers) is attributed as such.
 */
export function checkChunks(chunks) {
  const errors = [];
  for (const { fileName, modules } of chunks) {
    const ids = modules.map(id => id.replace(/\\/g, '/'));
    if (!ids.length) { errors.push(`chunk ${fileName} has no attribution`); continue; }
    for (const id of ids) if (FORBIDDEN_MODULES.some(pattern => pattern.test(id))) errors.push(`chunk ${fileName} holds ${id}`);
  }
  return errors;
}

/** Builds frontendDir into a scratch directory and checks every chunk and the initial graph. */
export async function checkBundle(frontendDir, baseGzip) {
  const root = resolve(frontendDir);
  const frontendRequire = createRequire(join(root, 'package.json'));
  const { build } = await import(pathToFileURL(frontendRequire.resolve('vite')).href);
  const out = mkdtempSync(join(tmpdir(), 'sw-product-bundle-'));
  try {
    const result = await build({ root, configFile: join(root, 'vite.config.ts'), publicDir: false, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
    const chunks = (Array.isArray(result) ? result : [result]).flatMap(r => r.output ?? [])
      .filter(item => item.type === 'chunk')
      .map(chunk => ({ fileName: chunk.fileName, modules: [...Object.keys(chunk.modules), ...(chunk.facadeModuleId ? [chunk.facadeModuleId] : [])] }));
    const errors = checkChunks(chunks);
    const graph = initialGraph(out);
    if (baseGzip !== undefined && graph.gzipBytes > baseGzip) errors.push(`the initial static graph is ${graph.gzipBytes} gzip bytes, larger than ${baseGzip} at PR 2's base`);
    return { errors, gzipBytes: graph.gzipBytes, chunks: graph.files.map(file => relative(out, file)) };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

async function main(argv) {
  const [mode, target, ...rest] = argv;
  const flag = name => { const i = rest.indexOf(name); return i === -1 ? undefined : rest[i + 1]; };
  let errors;
  if (mode === 'image' && target) {
    const paths = imagePaths(target);
    errors = checkImagePaths(paths);
    if (!paths.length) errors.push(`no ${HTML_ROOT} in ${target}`);
    console.log(`${target}: ${paths.length} paths under /${HTML_ROOT}`);
  } else if (mode === 'bundle' && target) {
    const base = flag('--base-gzip');
    const result = await checkBundle(target, base === undefined ? undefined : Number(base));
    errors = result.errors;
    console.log(`initial static graph: ${result.gzipBytes} gzip bytes across ${result.chunks.length} chunks`);
  } else if (mode === 'package' && target) {
    errors = checkPackage(JSON.parse(readFileSync(target, 'utf8')));
  } else {
    console.error('usage: verify-product-image.mjs image <image> | bundle <frontend dir> [--base-gzip <bytes>] | package <package.json>');
    process.exit(2);
  }
  for (const error of errors) console.error(`✖ ${error}`);
  if (errors.length) process.exit(1);
  console.log(`✓ ${mode} ${target}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));

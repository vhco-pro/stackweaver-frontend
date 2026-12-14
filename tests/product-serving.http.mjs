// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
// The product frontend image serves the platform only (#1143, AC-07): no public page, docs or crawler
// file of its own, the app shell under its mount, and `X-Robots-Tag: noindex, nofollow` on every
// response from the image's own locations, 404s and redirects included.
//
//   SW_PRODUCT_TEST_IMAGE=<image> node --test frontend/tests/product-serving.http.mjs   (requires Docker)
//
// The image is started unmodified twice on loopback ports: at the root with its own settings file, and
// at /stack with that same file's base path set to /stack, the mount's redirect and rewrite lines
// the chart renders, and an env.js naming it. It never connects
// to a dev stack or an API.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

const image = process.env.SW_PRODUCT_TEST_IMAGE ?? 'stackweaver-frontend:local';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const SETTINGS = '/etc/nginx/public-site-settings.conf';
const NOINDEX = 'noindex, nofollow';
const APP_ROUTE = '/app/acme/workspaces/demo';
const PUBLIC_PATHS = ['/landing', '/blog', '/compare/awx', '/ansible', '/contact', '/privacy', '/terms', '/docs', '/docs/api-reference/explorer', '/api/contact', '/sitemap.xml'];
const containers = [];
const stage = mkdtempSync(join(tmpdir(), 'sw-product-serving-'));
const fixtures = {};

async function ready(origin, id) {
  for (let attempt = 0; attempt < 200; attempt++) {
    try { if ((await fetch(origin + '/health', { signal: AbortSignal.timeout(1000) })).ok) return; } catch { /* still starting */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`nginx did not become ready: ${docker('logs', id)}`);
}

/** Starts the image; mounts, when given, replace the settings file and env.js. */
async function start(name, mounts = {}) {
  const id = docker('create', '--label', 'purpose=stackweaver-product-serving', '--publish', '127.0.0.1::8080', '--cap-drop=ALL', '--security-opt=no-new-privileges', image);
  containers.push(id);
  for (const [target, file] of Object.entries(mounts)) docker('cp', file, `${id}:${target}`);
  docker('start', id);
  const origin = 'http://' + docker('port', id, '8080/tcp');
  await ready(origin, id);
  fixtures[name] = origin;
}

const get = (origin, path, init = {}) => fetch(origin + path, { redirect: 'manual', ...init });

before(async () => {
  // The image's own settings file, with only the base path changed, is the mounted deployment.
  const probe = docker('create', image);
  try { docker('cp', `${probe}:${SETTINGS}`, join(stage, 'root.conf')); } finally { docker('rm', '--force', probe); }
  const defaults = readFileSync(join(stage, 'root.conf'), 'utf8');
  assert.match(defaults, /set \$sw_base_path "[^"]*";/, 'the image ships a settings file that sets $sw_base_path');
  // A mounted deployment's settings name the base path, redirect the bare mount and strip the prefix.
  writeFileSync(join(stage, 'stack.conf'), defaults.replace(/set \$sw_base_path "[^"]*";/, 'set $sw_base_path "/stack";')
    + '\nif ($uri = "/stack") { return 308 /stack/; }\nrewrite ^/stack(/.*)$ $1 last;\n');
  writeFileSync(join(stage, 'stack.js'), 'window.__STACKWEAVER__ = ' + JSON.stringify({ VITE_API_URL: '/api/v2', VITE_BASE_PATH: '/stack' }) + ';\n');
  await start('root');
  await start('stack', { [SETTINGS]: join(stage, 'stack.conf'), '/usr/share/nginx/html/env.js': join(stage, 'stack.js') });
});

after(() => {
  for (const id of containers) { try { docker('rm', '--force', id); } catch { /* already gone */ } }
  rmSync(stage, { recursive: true, force: true });
});

function assertNoindex(response, what) {
  assert.equal(response.headers.get('x-robots-tag'), NOINDEX, `${what} carries X-Robots-Tag: ${NOINDEX}`);
}

describe('the app shell', () => {
  for (const [name, mount] of [['root', ''], ['stack', '/stack']]) {
    it(`serves an app route with noindex, the mounted <base>, no canonical link and no public docs bootstrap (${name})`, async () => {
      const response = await get(fixtures[name], mount + APP_ROUTE);
      assert.equal(response.status, 200);
      assertNoindex(response, APP_ROUTE);
      const html = await response.text();
      assert.ok(html.includes(`<base href="${mount}/">`), `the shell names the ${mount || 'root'} mount as its base`);
      assert.ok(!html.includes('rel="canonical"'), 'the shell has no canonical link');
      assert.ok(!html.includes('id="sw-public-docs"'), 'the shell has no public docs bootstrap');
    });
  }

  it('serves / as the app shell with noindex', async () => {
    const response = await get(fixtures.root, '/');
    assert.equal(response.status, 200);
    assertNoindex(response, '/');
    const html = await response.text();
    assert.ok(html.includes('<base href="/">'), '/ is the base-aware app shell');
    assert.ok(!html.includes('rel="canonical"'), '/ has no canonical link');
  });

  it('serves /robots.txt and a built asset with noindex', async () => {
    const robots = await get(fixtures.root, '/robots.txt');
    assert.equal(robots.status, 200);
    assertNoindex(robots, '/robots.txt');
    const html = await (await get(fixtures.root, APP_ROUTE)).text();
    const asset = /(?:src|href)="(?:\.\/|\/)?(assets\/[^"]+\.(?:js|css))"/.exec(html)?.[1];
    assert.ok(asset, 'the shell references a built asset');
    const response = await get(fixtures.root, '/' + asset);
    assert.equal(response.status, 200);
    assertNoindex(response, '/' + asset);
  });

  it('redirects the bare mount to its slash with noindex', async () => {
    const response = await get(fixtures.stack, '/stack');
    assert.equal(response.status, 308);
    assert.equal(new URL(response.headers.get('location'), fixtures.stack).pathname, '/stack/');
    assertNoindex(response, 'the /stack redirect');
  });
});

describe('no public page of its own', () => {
  for (const path of PUBLIC_PATHS) {
    it(`returns 404 with noindex at ${path}`, async () => {
      const response = await get(fixtures.root, path);
      assert.equal(response.status, 404, `${path} is not served by the product`);
      assertNoindex(response, path);
    });
  }

  it('returns 404 with noindex for a contact POST', async () => {
    const response = await get(fixtures.root, '/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 404);
    assertNoindex(response, 'POST /api/contact');
  });
});

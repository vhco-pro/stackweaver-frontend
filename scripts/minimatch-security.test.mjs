// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
// @vitest-environment node

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'vitest'

const require = createRequire(import.meta.url)

// Ends a child process that hangs. It is not a speed budget: on a host busy with other suites a child
// can wait many seconds for the CPU before it does any work.
const HANG_MS = 120_000

// The two minimatch advisories on the frontend lockfile (GHSA-g3hv-75wg-m249 and
// GHSA-c859-jr93-m5j4) are fixed from 11.0.8. eslint and typescript-eslint resolve it
// through their own ranges; no override is needed.
test('the installed minimatch is at or above the advisory floor', () => {
  const [major, minor, patch] = require('minimatch/package.json').version.split('.').map(Number)
  assert.ok(major > 11 || (major === 11 && (minor > 0 || patch >= 8)),
    `minimatch ${require('minimatch/package.json').version} is below 11.0.8`)
})

test('minimatch.escape output matches exactly its literal input', () => {
  const { minimatch } = require('minimatch')
  const literals = ['!neg', 'a[b]c', 'x*y?z', '+(a|b)', '@(x)', '[!x]', 'a]b', '(paren)', '*', '?', '**', 'a[]b', '[a-z]']
  for (const literal of literals) {
    const pattern = minimatch.escape(literal)
    assert.equal(minimatch(literal, pattern), true, `escape(${literal}) does not match itself`)
    for (const other of ['ab', 'a', 'x', `${literal}x`]) {
      assert.equal(minimatch(other, pattern), false, `escape(${literal}) also matches ${other}`)
    }
  }
})

test('minimatch bounds advisory globparts amplification in a limited child process', () => {
  // Spawn Node directly (no shell) and assert both CPU time (unaffected by host scheduling wait)
  // and wall-clock hang timeout so a runaway expansion fails cleanly.
  const child = spawnSync(process.execPath, [
    '--max-old-space-size=96',
    '-e',
    `
      const assert = require('node:assert/strict')
      const { Minimatch, minimatch } = require(process.argv[1])
      const cpuStart = process.cpuUsage()
      assert.equal(minimatch('src/a/file.ts', 'src/**/{a,b}/**/*.ts'), true)
      assert.equal(minimatch('other/file.ts', 'src/**/{a,b}/**/*.ts'), false)
      const pattern = '**/../a/b/'.repeat(14) + 'target'
      let result
      try {
        const matcher = new Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 256 })
        result = { outcome: 'compiled', patterns: matcher.globParts.length }
      } catch (error) {
        if (!(error instanceof RangeError) || !error.message.includes('too many patterns')) throw error
        result = { outcome: 'bounded-rejection' }
      }
      const cpu = process.cpuUsage(cpuStart)
      result.cpuSeconds = (cpu.user + cpu.system) / 1e6
      process.stdout.write(JSON.stringify(result))
    `,
    require.resolve('minimatch'),
  ], {
    encoding: 'utf8',
    env: { NODE_OPTIONS: '' },
    timeout: HANG_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024,
  })

  assert.equal(child.status, 0,
    `Advisory pattern exceeded its bounds or failed. signal=${child.signal}, error=${child.error?.code}, stderr=${child.stderr}`)
  const result = JSON.parse(child.stdout)
  assert.ok(result.cpuSeconds <= 3, `Advisory pattern spent ${result.cpuSeconds.toFixed(2)}s CPU (limit 3s)`)
  if (result.outcome === 'compiled') assert.ok(result.patterns <= 256)
  else assert.equal(result.outcome, 'bounded-rejection')
}, HANG_MS + 10_000)

test('ESLint preserves explicit brace and globstar file selection from both entry paths', () => {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'stackweaver-minimatch-selection-')))
  const fixture = path.join(directory, 'fixture')
  const included = ['src/a/keep.ts', 'src/nested/b/deep/keep.tsx']
  const excluded = [
    'src/.hidden/a/keep.ts',
    'src/ignored/a/keep.ts',
    'src/nested/a/ignored.test.ts',
    'node_modules/a/keep.ts',
  ]

  try {
    for (const file of [...included, ...excluded]) {
      const target = path.join(fixture, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, '')
    }
    const config = path.join(directory, 'eslint.config.mjs')
    writeFileSync(config, `export default [
      { ignores: ['**/.*/**', '**/ignored/**', '**/*.test.ts'] },
      { files: ['src/**/{a,b}/**/*.{ts,tsx}'] },
    ]\n`)
    const eslint = path.join(path.dirname(require.resolve('eslint/package.json')), 'bin/eslint.js')

    for (const entry of ['.', './src']) {
      const child = spawnSync(process.execPath, [
        eslint, '--no-config-lookup', '--config', config, '--format', 'json', entry,
      ], { cwd: fixture, encoding: 'utf8', timeout: HANG_MS, maxBuffer: 1024 * 1024 })
      assert.equal(child.status, 0, 
        `ESLint fixture failed for ${entry}. signal=${child.signal}, error=${child.error?.code}, stderr=${child.stderr}`)
      const results = JSON.parse(child.stdout)
      const selected = results.map(result => path.relative(fixture, result.filePath).split(path.sep).join('/')).sort()
      assert.deepEqual(selected, included, `File selection changed for ${entry}`)
      assert.ok(results.every(result => result.errorCount === 0 && result.warningCount === 0))
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}, 2 * HANG_MS + 10_000)

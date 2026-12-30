// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: false,
    // happy-dom gives component tests (@testing-library/react) a DOM without a real
    // browser. Pure-logic helper tests are unaffected - they just ignore the DOM globals.
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    // Vitest's default is 5 seconds. A page test can need 2 seconds of CPU on an idle host, and hosts
    // run several suites at once, so shorter limits failed tests that were only waiting for the CPU.
    testTimeout: 60_000,
  },
})

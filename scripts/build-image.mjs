// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { execFileSync } from 'node:child_process';
import { build } from 'vite';

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-b'], { stdio: 'inherit' });
await build({ build: { license: { fileName: 'dependency-licenses.md' } } });
execFileSync(process.execPath, ['scripts/build-app-shell.mjs'], { stdio: 'inherit' });

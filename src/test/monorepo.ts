// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Whether this frontend sits in the monorepo, beside the docs and E2E trees a few guards read. The
 * frontend satellite holds only this directory, so those guards run in the monorepo alone, where the
 * files they read are kept current (#1143).
 */
export const inMonorepo = existsSync(join(dirname(fileURLToPath(import.meta.url)), '../../../go.work'));

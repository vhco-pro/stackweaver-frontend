// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Never inlined, so a page only fetches the icons it shows.
const files = import.meta.glob<string>('../../assets/cloud/**/*.{svg,png}', { eager: true, import: 'default', query: '?url&no-inline' });

/** The file for an icon path of the resource mappings. Without its folder a provider has no icons. */
export function cloudIcon(path?: string) {
  return path ? files['../../assets/cloud/' + path] : undefined;
}

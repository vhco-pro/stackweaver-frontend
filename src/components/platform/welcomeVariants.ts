// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

const LABELS: Record<string, string> = {
  'one-at-a-time': 'One at a time',
  'takes-shape': 'Takes shape',
  combined: 'Combined',
};

/** A presentation of the welcome page as an administrator reads it. */
export const welcomeVariantLabel = (variant: string) => LABELS[variant] ?? variant;

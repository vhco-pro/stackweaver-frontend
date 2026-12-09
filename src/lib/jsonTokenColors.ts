// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The platform's JSON token colours, shared by every JSON view: the OpenTofu run, plan, output and
 * state viewers (JsonSyntaxHighlighter, JsonViewer, ResourceDiffView), the Ansible run viewer and
 * the application code block (components/code/CodeBlock). Change a colour here and every view
 * follows.
 *
 * Each entry pairs a light value with a `dark:` value. The light values are the -700 steps for
 * orange and green, because their -600 steps fall below WCAG AA (4.5:1) for small text on the
 * light code frame (#f8fafc) and on white cards; blue, purple and gray pass at the steps used.
 */
export const jsonTokenColors = {
  key: 'text-orange-700 dark:text-orange-400',
  string: 'text-green-700 dark:text-green-400',
  number: 'text-blue-600 dark:text-blue-400',
  boolean: 'text-purple-600 dark:text-purple-400',
  null: 'text-gray-500 dark:text-gray-400',
  objectBracket: 'text-blue-600 dark:text-blue-400',
  arrayBracket: 'text-purple-600 dark:text-purple-400',
  punctuation: 'text-muted-foreground',
} as const;

export type JsonTokenColor = keyof typeof jsonTokenColors;

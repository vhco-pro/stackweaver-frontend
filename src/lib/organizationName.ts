// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The rule for a new organization name, as the API applies it on create and rename: letters from a
// to z, digits, hyphens and underscores, at least one letter or digit, at most 200 characters.

export const ORGANIZATION_NAME_MAX_LENGTH = 200;

// Letters that Unicode does not split into a plain letter and an accent.
const PLAIN: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D' };

/**
 * The name an organization gets for what a person typed: "Acme Cloud" becomes "Acme-Cloud" and "Café"
 * becomes "Cafe". A name that follows the rule stays as it is. Empty when nothing usable was typed.
 */
export function organizationNameFor(typed: string): string {
  const plain = typed
    .trim()
    .replace(/[ßæÆœŒøØłŁđĐ]/g, (letter) => PLAIN[letter])
    .normalize('NFD')
    .replace(/[̀-ͯ'’]/g, '');
  const name = plain
    // A run of signs with a refused one in it becomes one hyphen, and nothing at either end.
    .replace(/[^A-Za-z0-9_]*[^A-Za-z0-9_-][^A-Za-z0-9_]*/g, (run: string, at: number) => (at === 0 || at + run.length === plain.length ? '' : '-'));
  return /[A-Za-z0-9]/.test(name) ? name : '';
}

/** Why what was typed gives no usable name; undefined when it does, or when nothing was typed. */
export function organizationNameProblem(typed: string): string | undefined {
  if (!typed.trim()) return undefined;
  const name = organizationNameFor(typed);
  if (!name) return 'Use at least one letter from a to z or a number.';
  if (name.length > ORGANIZATION_NAME_MAX_LENGTH) return `That is too long. Use ${ORGANIZATION_NAME_MAX_LENGTH} characters or fewer.`;
  return undefined;
}

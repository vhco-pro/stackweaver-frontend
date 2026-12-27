// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** Label shown wherever a template or job displays forks when the value is 0 (not set). */
export const FORKS_UNSET_LABEL = "set by ansible.cfg, or Ansible's default of 5";

/** Hint shown under a forks input field explaining what an empty field means. */
export const FORKS_HINT = "Empty means set by ansible.cfg, or Ansible's default of 5.";

/** A forks field as entered: its integer value (0 means not set), or why it cannot be saved. */
export type ForksField = { forks: number; error?: undefined } | { forks?: undefined; error: string };

/**
 * Reads a forks input field. Only a genuinely empty string or 0 means not set (0, so ansible.cfg
 * or Ansible's default of 5 applies). Whitespace-only, negative, or non-integer text is refused
 * with a reason.
 */
export function parseForks(text: string): ForksField {
  if (text === '') return { forks: 0 };
  const t = text.trim();
  if (!/^-?\d+$/.test(t)) return { error: 'Enter a whole number, or leave empty for ansible.cfg.' };
  const n = Number(t);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { error: 'Forks cannot be negative. Leave the field empty for ansible.cfg.' };
  }
  return { forks: n };
}

/** A stored forks count as the text a form field shows; 0 or unset is empty. */
export function forksText(forks: number | null | undefined): string {
  return forks && forks > 0 ? String(forks) : '';
}

/** A stored forks count as displayed on a template or job: the number, or FORKS_UNSET_LABEL for 0. */
export function formatForks(forks: number | null | undefined): string {
  return forks && forks > 0 ? String(forks) : FORKS_UNSET_LABEL;
}

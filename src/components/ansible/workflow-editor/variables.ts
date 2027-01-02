// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { formatScheduleExtraVars, parseScheduleExtraVars } from '@/lib/schedules/extra-vars';
import { parseExactNumbers } from '@/utils/ansible-jsonapi';

/** The stored JSON of a step's variables as the YAML the panel shows. Nothing is an empty text. */
export function shownVariables(stored: string): string {
  if (['', '{}', 'null'].includes(stored)) return '';
  try {
    return formatScheduleExtraVars(parseExactNumbers(stored) as object);
  } catch {
    return stored;
  }
}

/** What was typed, YAML or the JSON inside it, as the JSON to store. Throws an error the panel shows. */
export function storedVariables(text: string): string {
  if (!text.trim()) return '';
  try {
    return JSON.stringify(parseScheduleExtraVars(text));
  } catch (err: unknown) {
    // The parser adds the line it stopped at below its message.
    throw new Error(err instanceof Error ? err.message.split('\n')[0].replace(/:$/, '.') : 'These variables cannot be read.', { cause: err });
  }
}

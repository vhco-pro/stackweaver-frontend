// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import type { AnsibleInventoryHost } from '@/api/ansible';

/** The host edit dialog's fields, as it normalizes them when it opens. */
export interface HostEditForm {
  name: string;
  description: string;
  hostname: string;
  /** As typed; empty means the host names no port. */
  port: string;
  enabled: boolean;
}

/** Validates an optional host port input; empty means none. */
export function hostPortError(raw: string): string | undefined {
  const port = raw.trim();
  if (port !== '' && !(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) {
    return 'Enter a port from 1 to 65535.';
  }
  return undefined;
}

/**
 * The attributes a host edit sends: only the fields that differ from the values the dialog opened
 * with, so a save never writes back a value a sync changed while the dialog was open. A cleared
 * description or hostname is sent as an empty string, and a cleared port is sent as null, so a
 * deliberate clear is kept.
 */
export function changedHostFields(opened: HostEditForm, form: HostEditForm): Partial<AnsibleInventoryHost> {
  const changes: Partial<AnsibleInventoryHost> = {};
  if (form.name !== opened.name) changes.name = form.name;
  if (form.description !== opened.description) changes.description = form.description;
  if (form.hostname !== opened.hostname) changes.hostname = form.hostname;
  const port = form.port.trim();
  if (port !== opened.port) changes.port = port === '' ? null : Number(port);
  if (form.enabled !== opened.enabled) changes.enabled = form.enabled;
  return changes;
}

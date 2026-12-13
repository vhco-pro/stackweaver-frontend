// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** The host edit dialog's fields, as it normalizes them when it opens. */
export interface HostEditForm {
  name: string;
  description: string;
  hostname: string;
  port: number;
  enabled: boolean;
}

/**
 * The attributes a host edit sends: only the fields that differ from the values the dialog opened
 * with, so a save never writes back a value a sync changed while the dialog was open. A cleared
 * description or hostname is sent as an empty string, so a deliberate clear is kept.
 */
export function changedHostFields(opened: HostEditForm, form: HostEditForm): Partial<HostEditForm> {
  const changes: Partial<HostEditForm> = {};
  if (form.name !== opened.name) changes.name = form.name;
  if (form.description !== opened.description) changes.description = form.description;
  if (form.hostname !== opened.hostname) changes.hostname = form.hostname;
  if (form.port !== opened.port) changes.port = form.port;
  if (form.enabled !== opened.enabled) changes.enabled = form.enabled;
  return changes;
}

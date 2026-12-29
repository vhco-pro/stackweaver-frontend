// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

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

/** One membership request of a host save. */
export interface HostGroupWrite {
  change: 'add' | 'remove';
  groupId: string;
}

/**
 * What a save says when one of its membership requests failed: that group, what was asked of it and
 * why it failed, then the groups the save did not get to. `left` holds the changes that are not stored.
 */
export function hostGroupFailure(failed: HostGroupWrite, reason: string, left: HostGroupChanges, nameOf: (groupId: string) => string): string {
  const what = failed.change === 'add' ? `add the host to ${nameOf(failed.groupId)}` : `remove the host from ${nameOf(failed.groupId)}`;
  const rest = [...left.add, ...left.remove].filter((id) => id !== failed.groupId).map(nameOf);
  const message = `Could not ${what}: ${reason.replace(/[.\s]+$/, '')}.`;
  return rest.length > 0 ? `${message} Also not changed: ${rest.join(', ')}.` : message;
}

/** The changes of a save that a host's stored membership does not show. */
export function unsavedHostGroups(changes: HostGroupChanges, stored: readonly string[]): HostGroupChanges {
  const now = new Set(stored);
  return { add: changes.add.filter((id) => !now.has(id)), remove: changes.remove.filter((id) => now.has(id)) };
}

/** The membership changes a host save makes: the groups it joins and the groups it leaves. */
export interface HostGroupChanges {
  add: string[];
  remove: string[];
}

/**
 * The groups a host save adds and removes: only those the person toggled since the dialog opened,
 * so a save never undoes a membership another change made while the dialog was open.
 */
export function changedHostGroups(opened: readonly string[], selected: readonly string[]): HostGroupChanges {
  const before = new Set(opened);
  const after = new Set(selected);
  return {
    add: selected.filter((id) => !before.has(id)),
    remove: opened.filter((id) => !after.has(id)),
  };
}

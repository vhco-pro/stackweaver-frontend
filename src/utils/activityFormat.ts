// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// Pure formatting for activity-feed notifications, extracted from
// useActivityNotifications so the (action -> title/message/type) mapping is
// unit-testable without rendering the hook. Behaviour is verbatim from the
// original switch - see activityFormat.test.ts for the locked-in cases.

export interface ActivityAttributes {
  action: string;
  resource_type?: unknown;
  details?: Record<string, unknown> | null;
}

/**
 * One-line description of an activity, for feeds that render a single sentence per row (the
 * dashboard's Recent Activity card and the Activity Log page). Notification toasts use
 * {@link formatActivityNotification} for their title, body and severity.
 */
export function formatActivityDescription(attrs: ActivityAttributes): string {
  const details = attrs.details || {};
  const resourceNameStr = stringifyDetail(details.resource_name, '');
  const named = resourceNameStr ? ` "${resourceNameStr}"` : '';
  const resourceType = resourceLabel(attrs.resource_type);

  switch (attrs.action) {
    case 'create':
      return `Created ${resourceType}${named}`;
    case 'update':
      return `Updated ${resourceType}${named}`;
    case 'delete':
      return `Deleted ${resourceType}${named}`;
    case 'team_sync.membership_removed':
      return 'Team membership removed by SSO sync';
    case 'team_sync.org_membership_removed':
      return 'Organization membership removed by SSO sync';
    case 'state.recovered':
      return 'Recovered state version';
    case 'run_plan':
    case 'run_apply':
    case 'run_destroy': {
      const operation = runOperation(stringifyDetail(details.operation || attrs.action, ''));
      const status = stringifyDetail(details.status || 'started', 'started');
      return `${sentenceStart(operation)} run ${status}${details.workspace_id ? ' for workspace' : ''}`;
    }
    default:
      return `${sentenceStart(String(attrs.action))} ${resourceType}${named}`;
  }
}

// Words a resource type spells in capitals when it is shown to a person.
const ACRONYMS: Record<string, string> = { api: 'API', vcs: 'VCS', ssh: 'SSH', oidc: 'OIDC', gpg: 'GPG', tls: 'TLS', ip: 'IP', url: 'URL' };

/**
 * A resource type as words a person reads: `agent_pool` is "agent pool", `api_key` "API key". An
 * empty type is "resource". Activity rows carry the API's type identifier, never display text.
 */
export function resourceLabel(type: unknown): string {
  const words = stringifyDetail(type, '').split(/[_\s-]+/).filter(Boolean);
  if (words.length === 0) return 'resource';
  return words.map((w) => ACRONYMS[w.toLowerCase()] ?? w.toLowerCase()).join(' ');
}

/** The label at the start of a sentence: "Agent pool", "API key". */
const sentenceStart = (label: string) => label.charAt(0).toUpperCase() + label.slice(1);

/** A run's operation: the details' operation, or the action without its `run_` prefix. */
const runOperation = (operation: string) => operation.replace(/^run_/, '');

/** Renders an untyped detail value as text, JSON-encoding objects rather than printing [object Object]. */
function stringifyDetail(value: unknown, fallback: string): string {
  if (value == null) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return String(value);
}

export interface ActivityNotificationContent {
  title: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
}

export function formatActivityNotification(attrs: ActivityAttributes): ActivityNotificationContent {
  const details = attrs.details || {};
  // The name is the recorded resource name only; the type is never shown as if it were one.
  const resourceNameRaw = details.resource_name;
  let resourceNameStr = '';
  if (resourceNameRaw) {
    if (typeof resourceNameRaw === 'string') {
      resourceNameStr = resourceNameRaw;
    } else if (typeof resourceNameRaw !== 'object' && resourceNameRaw !== null) {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      resourceNameStr = String(resourceNameRaw);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      resourceNameStr = String(resourceNameRaw);
    }
  }

  let title: string;
  let message: string;
  let type: 'success' | 'error' | 'info' | 'warning';

  const label = resourceLabel(attrs.resource_type);

  switch (attrs.action) {
    case 'create':
      title = `${sentenceStart(label)} created`;
      message = resourceNameStr ? `"${resourceNameStr}" was created` : `New ${label} created`;
      type = 'success';
      break;
    case 'update':
      title = `${sentenceStart(label)} updated`;
      message = resourceNameStr ? `"${resourceNameStr}" was updated` : `${sentenceStart(label)} updated`;
      type = 'info';
      break;
    case 'delete':
      title = `${sentenceStart(label)} deleted`;
      message = resourceNameStr ? `"${resourceNameStr}" was deleted` : `${sentenceStart(label)} deleted`;
      type = 'warning';
      break;
    case 'run_plan':
    case 'run_apply':
    case 'run_destroy': {
      title = 'Run started';
      const operationRaw = details.operation || attrs.action;
      const statusRaw = details.status || 'started';
      const operationStr = typeof operationRaw === 'string'
        ? operationRaw
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        : (operationRaw != null && typeof operationRaw !== 'object' ? String(operationRaw) : '');
      const statusStr = typeof statusRaw === 'string'
        ? statusRaw
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        : (statusRaw != null && typeof statusRaw !== 'object' ? String(statusRaw) : 'started');
      message = `${sentenceStart(runOperation(operationStr))} run ${statusStr}`;
      type = details.status === 'completed' || details.status === 'applied' || details.status === 'planned_and_finished' ? 'success' : 'info';
      break;
    }
    default:
      title = 'Activity';
      message = `${sentenceStart(String(attrs.action))} ${label}`;
      type = 'info';
  }

  return { title, message, type };
}

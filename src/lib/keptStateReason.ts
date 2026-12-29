// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The reasons a kept state is stored with (KeptStateReason in core/runnercontract/state_upload.go), as a
// person reads them.
const REASONS: Record<string, string> = {
  'state-superseded': 'The state of the workspace changed while this apply was running, or a newer attempt took over.',
  'state-held': 'Somebody else held the workspace when the state arrived (a lock or another run), or the workspace was deleted at that time.',
  state_recovery_pending: 'The workspace was waiting for the state of another apply to be recovered.',
  state_publication_busy: 'The API was too busy to take the state.',
  state_publication_size: 'The state is too large to become the current state.',
  request_body_too_large: 'The state is too large to become the current state.',
  workspace_state_busy: 'Another operation on the state of the workspace was under way.',
  'job-token-revoked': 'The run had ended when the state arrived.',
  'job-terminal': 'The run had ended when the state arrived.',
  'job-deleted': 'The run was deleted before the state arrived.',
  unknown: 'The state was refused for a reason that was not recorded.',
  state_invalid: 'The apply left a file that is not a valid state.',
};

export function keptStateReason(code: string): string {
  return REASONS[code] ?? `The state was refused (${code}).`;
}

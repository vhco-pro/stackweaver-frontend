// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

export function accessLevelLabel(value: string) {
  if (value === 'custom') return 'Custom access';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function storedPermissionLabel(field: string, value: string | boolean) {
  if (field === 'runs' && (value === 'plan' || value === 'apply')) {
    return `${value} (whoever can plan can read the workspace's variables, credentials and state)`;
  }
  if (field === 'teams' && value === 'manage') {
    return "manage (with organization team management, can manage this project's team access)";
  }
  if (field === 'variables' && value === 'write') return 'write (stored, works as read)';
  return `${String(value)} (stored, no effect)`;
}

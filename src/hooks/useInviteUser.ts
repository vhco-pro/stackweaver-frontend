// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { organizationMembershipsApi } from '@/api/client';
import { apiErrorDetail } from '@/lib/apiError';
import { toast } from '@/lib/toast';

/**
 * The invitation form's state and request: one address, invited to the organization. `onInvited` runs
 * after the invitation exists and the field is empty again; `saving` stays on until it settles. The
 * outcome is a message at the edge of the screen, or, with `inline`, `outcome` for the page to show
 * where a message would cover what the person needs next.
 */
export function useInviteUser(organization: string, onInvited: () => void | Promise<void>, { inline = false } = {}) {
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string }>();

  const tell = (ok: boolean, message: string) => {
    if (inline) setOutcome({ ok, message });
    else if (ok) toast.success(message);
    else toast.error(message);
  };

  const invite = async () => {
    if (!email.trim()) {
      tell(false, 'Email is required');
      return;
    }

    try {
      setSaving(true);
      // Roles are deprecated - permissions come from team memberships
      await organizationMembershipsApi.create(organization, { email: email.trim() });
      tell(true, 'Invitation created. The person must sign in with this address and accept.');
      setEmail('');
      await onInvited();
    } catch (err) {
      tell(false, apiErrorDetail(err, 'Could not invite user'));
    } finally {
      setSaving(false);
    }
  };

  return { email, setEmail, saving, invite, outcome };
}

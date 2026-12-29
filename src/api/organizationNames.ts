// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { hasStatus } from '@/lib/apiError';
import { apiClient } from './client';

export const organizationNamesApi = {
  /**
   * Whether a new organization can get the name: false when one holds it or held it before. `null` when
   * this API has no check, as before the welcome page; creating the organization then decides.
   */
  async isAvailable(name: string): Promise<boolean | null> {
    try {
      const { data } = await apiClient.get<{ data: { attributes: { available: boolean } } }>(
        `/account/organization-name-check?name=${encodeURIComponent(name)}`,
      );
      return data.attributes.available;
    } catch (error: unknown) {
      if (hasStatus(error, 404)) return null;
      throw error;
    }
  },
};

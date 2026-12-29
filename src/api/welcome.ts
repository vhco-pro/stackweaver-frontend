// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The signed-in person's way to their first organization (`/api/v2/account/welcome`): whether the
// welcome page shows, which presentation of it, and how far they are.

import { hasStatus } from '@/lib/apiError';
import { getRelationship, type JsonApiResource } from '@/utils/jsonapi';
import { apiClient } from './client';

export type WelcomeVariant = 'one-at-a-time' | 'takes-shape' | 'combined';
export type WelcomeTool = 'opentofu' | 'ansible';
export type WelcomeStep = 'name' | 'git' | 'people' | 'done';

export interface WelcomeState {
  /** The welcome page shows instead of the dashboard. */
  active: boolean;
  /** Null until the page was shown for the first time. */
  variant: WelcomeVariant | null;
  step: WelcomeStep | null;
  /** Empty until chosen. */
  tools: WelcomeTool[];
  /** The organization created on the way, while the person owns it. */
  organization: string | null;
}

const PATH = '/account/welcome';
type Answer = { data: JsonApiResource };

const fromResource = ({ data }: Answer): WelcomeState => {
  const { active, variant, step, tools } = data.attributes as Partial<Omit<WelcomeState, 'organization'>>;
  return {
    active: active ?? false,
    variant: variant ?? null,
    step: step ?? null,
    tools: tools ?? [],
    organization: getRelationship(data, 'organization')?.id ?? null,
  };
};

const update = (body: Record<string, unknown>) =>
  apiClient.patch<Answer>(PATH, { data: { type: 'account-welcomes', ...body } }).then(fromResource);

export const welcomeApi = {
  /** `null` when this API has no welcome page. */
  async get(): Promise<WelcomeState | null> {
    try {
      return fromResource(await apiClient.get<Answer>(PATH));
    } catch (error: unknown) {
      if (hasStatus(error, 404)) return null;
      throw error;
    }
  },
  /** The page is shown: the API picks the presentation, or answers the one it picked before. */
  start: () => apiClient.post<Answer>(PATH, { data: { type: 'account-welcomes' } }).then(fromResource),
  saveTools: (tools: WelcomeTool[]) => update({ attributes: { tools } }),
  /** The step belongs to an organization, so a late request cannot move another one. */
  saveStep: (organization: string, step: 'git' | 'people' | 'done') =>
    update({ attributes: { step }, relationships: { organization: { data: { type: 'organizations', id: organization } } } }),
};

/** How one presentation of the welcome page did, over the people who got it by chance. */
export interface WelcomeResult {
  variant: WelcomeVariant;
  started: number;
  created: number;
  finished: number;
  connectedGit: number;
  invited: number;
  /** Null while nobody created an organization. */
  medianSeconds: number | null;
}

/** The counts per presentation, for platform administrators; `null` when this API has none. */
export async function fetchWelcomeResults(): Promise<WelcomeResult[] | null> {
  try {
    const { data } = await apiClient.get<Answer>('/admin/welcome-results');
    const { variants } = data.attributes as {
      variants: Array<Record<'started' | 'created-organization' | 'finished' | 'connected-git' | 'invited', number>
        & { variant: WelcomeVariant; 'median-seconds-to-organization': number | null }>;
    };
    return variants.map((row) => ({
      variant: row.variant, started: row.started, created: row['created-organization'], finished: row.finished,
      connectedGit: row['connected-git'], invited: row.invited, medianSeconds: row['median-seconds-to-organization'],
    }));
  } catch (error: unknown) {
    if (hasStatus(error, 404)) return null;
    throw error;
  }
}

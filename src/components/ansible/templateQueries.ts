// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * A job template's credential, notification and access reads, shared by their cards and the job
 * template page's section counts, so each is one cache entry.
 */

import { useQuery } from '@tanstack/react-query';
import { ansibleJobTemplatesApi, ansibleNotificationsApi } from '@/api/ansible';
import { apiClient } from '@/api/client';
import type { JsonApiResource } from '@/utils/jsonapi';

export interface AttachedCredential {
  id: string;
  name: string;
  credential_type: string;
  /** What the pages call its type: the name of a custom one, and the kind of any other. */
  type_label: string;
  vault_id?: string;
  username?: string;
}

export interface NotificationAttachment {
  id: string;
  templateName: string;
  onStarted: boolean;
  onSuccess: boolean;
  onFailure: boolean;
}

export interface TeamAccess {
  teamName: string;
  read: boolean;
  write: boolean;
  execute: boolean;
}

export const credentialTypeLabel = (type?: string, customTypeName?: string) => (type === 'custom' && customTypeName) || type || '';

export const templateCredentialsKey = (templateId: string) => ['templateCredentials', templateId];
export const templateNotificationsKey = (templateId: string) => ['templateNotifications', templateId];

export function useTemplateCredentials(templateId: string) {
  return useQuery({
    queryKey: templateCredentialsKey(templateId),
    queryFn: async () => {
      const res = await ansibleJobTemplatesApi.listCredentials(templateId);
      return (res.data || []).map((r): AttachedCredential => ({
        id: r.id,
        name: (r.attributes?.name as string) || '',
        credential_type: (r.attributes?.['credential-type'] as string) || '',
        type_label: credentialTypeLabel(r.attributes?.['credential-type'] as string | undefined, r.attributes?.['credential-type-name'] as string | undefined),
        vault_id: r.attributes?.['vault-id'] as string | undefined,
        username: r.attributes?.username as string | undefined,
      }));
    },
    enabled: !!templateId,
  });
}

export function useTemplateNotifications(templateId: string) {
  return useQuery({
    queryKey: templateNotificationsKey(templateId),
    queryFn: async () => {
      const res = await ansibleNotificationsApi.listForJobTemplate(templateId);
      return (res.data || []).map((r): NotificationAttachment => ({
        id: r.id,
        templateName: (r.attributes?.['notification-template-name'] as string) || '',
        onStarted: Boolean(r.attributes?.['on-started']),
        onSuccess: Boolean(r.attributes?.['on-success']),
        onFailure: Boolean(r.attributes?.['on-failure']),
      }));
    },
    enabled: !!templateId,
  });
}

export function useTemplateAccess(templateId: string) {
  return useQuery({
    queryKey: ['templateAccess', templateId],
    queryFn: async () => {
      const res = await apiClient.get<{ data: JsonApiResource[] }>(`/ansible/job-templates/${templateId}/access`);
      return (res.data || []).map((r): TeamAccess => ({
        teamName: (r.attributes?.['team-name'] as string) || '',
        read: Boolean(r.attributes?.read),
        write: Boolean(r.attributes?.write),
        execute: Boolean(r.attributes?.execute),
      }));
    },
    enabled: !!templateId,
  });
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { QueryClient } from '@tanstack/react-query';

export const credentialTypesKey = (orgName: string) => ['credentialTypes', orgName];

/**
 * Marks every cached list that names a credential or its type as out of date, for after a write of either:
 * the page of the credentials, the pickers that offer them, the ones a template holds and the types with
 * their counts. The promise ends when the lists on the screen were read again.
 */
export function refreshCredentials(queryClient: QueryClient, orgName: string): Promise<unknown> {
  return Promise.all([
    credentialTypesKey(orgName),
    ['credentials', orgName],
    ['templateCredentialOptions', orgName],
    ['jobTemplateFormData', orgName],
    ['inventoryCredentialOptions', orgName],
    ['registryCredentials', orgName],
    ['templateCredentials'],
  ].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

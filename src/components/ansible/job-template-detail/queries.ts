// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/** The job template page's query keys that more than one component reads or invalidates. */

export const effectiveVariablesKey = (templateId: string) => ['templateEffectiveVariables', templateId];

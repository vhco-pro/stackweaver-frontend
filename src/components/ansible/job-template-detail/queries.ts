// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** The job template page's query keys that more than one component reads or invalidates. */

export const effectiveVariablesKey = (templateId: string) => ['templateEffectiveVariables', templateId];

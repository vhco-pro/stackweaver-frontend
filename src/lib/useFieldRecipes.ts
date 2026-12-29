// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useControlStyle } from '@/contexts/ControlStyleContext';
import { fieldRecipes } from '@/lib/controlStyles';

/** The form-control recipes of the user's control style, for the primitives in components/ui. */
export function useFieldRecipes() {
  return fieldRecipes[useControlStyle()];
}

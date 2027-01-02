// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { AnsibleWorkflow } from '@/api/ansible';
import { parseExtraVars } from '@/components/ansible/launch-prompts';
import type { JsonApiResource } from '@/utils/jsonapi';

/** The settings of a workflow, from a JSON:API answer. */
export function readWorkflow(resource: JsonApiResource): AnsibleWorkflow {
  const attrs = resource.attributes || {};
  const rels = resource.relationships || {};
  // Existing workflow rows can contain JSON null, which the API returns as text.
  const extraVars = attrs['extra-vars'] === 'null' ? undefined : attrs['extra-vars'];
  
  const getRelationshipId = (rel: { data?: { id: string } | Array<{ id: string }> } | undefined): string | undefined => {
    if (!rel?.data) return undefined;
    return Array.isArray(rel.data) ? rel.data[0]?.id : rel.data.id;
  };
  
  return {
    id: resource.id,
    organization_id: getRelationshipId(rels.organization) || '',
    project_id: getRelationshipId(rels.project),
    inventory_id: getRelationshipId(rels.inventory),
    name: (typeof attrs.name === 'string' ? attrs.name : '') || '',
    description: (typeof attrs.description === 'string' ? attrs.description : '') || '',
    allow_simultaneous: (typeof attrs['allow-simultaneous'] === 'boolean' ? attrs['allow-simultaneous'] : false) || false,
    ask_variables_on_launch: (typeof attrs['ask-variables-on-launch'] === 'boolean' ? attrs['ask-variables-on-launch'] : false) || false,
    ask_inventory_on_launch: (typeof attrs['ask-inventory-on-launch'] === 'boolean' ? attrs['ask-inventory-on-launch'] : false) || false,
    ask_limit_on_launch: (typeof attrs['ask-limit-on-launch'] === 'boolean' ? attrs['ask-limit-on-launch'] : false) || false,
    extra_vars: typeof extraVars === 'string' ? parseExtraVars(extraVars)
      : extraVars && typeof extraVars === 'object' ? extraVars as Record<string, unknown> : undefined,
    extra_vars_text: typeof extraVars === 'string' ? extraVars : undefined,
    limit: (typeof attrs.limit === 'string' ? attrs.limit : '') || '',
    survey_enabled: (typeof attrs['survey-enabled'] === 'boolean' ? attrs['survey-enabled'] : false) || false,
    survey_spec: (typeof attrs['survey-spec'] === 'object' ? attrs['survey-spec'] as Record<string, unknown> : undefined),
    created_at: (typeof attrs['created-at'] === 'string' ? attrs['created-at'] : '') || '',
    updated_at: (typeof attrs['updated-at'] === 'string' ? attrs['updated-at'] : '') || '',
  };
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { ReadError } from '@/components/layout/ReadError';
import { AccessSection } from './job-template-detail/sections';
import { useTemplateAccess } from './templateQueries';

interface TemplateAccessCardProps {
  templateId: string;
}

/**
 * Read-only summary of which teams can view, edit and execute this job template, derived from
 * organization and project team access, as the job template lab lists it.
 */
export function TemplateAccessCard({ templateId }: TemplateAccessCardProps) {
  const { data: access, isError, isFetching, refetch } = useTemplateAccess(templateId);
  return (
    <>
      {isError && (
        <ReadError message="Could not load team access" retry={() => { void refetch(); }} fetching={isFetching} />
      )}
      {(!isError || (access?.length ?? 0) > 0) && <AccessSection access={access} />}
    </>
  );
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useQuery } from '@tanstack/react-query';
import { projectsApi } from '@/api/client';
import { ReadError } from '@/components/layout/ReadError';
import { AccessSection } from './job-template-detail/sections';
import { useTemplateAccess } from './templateQueries';

interface TemplateAccessCardProps {
  templateId: string;
  org: string;
  projectId: string;
}

/**
 * Read-only summary of which teams can view, edit and execute this job template, derived from
 * organization and project team access, as the job template lab lists it.
 */
export function TemplateAccessCard({ templateId, org, projectId }: TemplateAccessCardProps) {
  const { data: access, isError, isFetching, refetch } = useTemplateAccess(templateId);
  const project = useQuery({
    queryKey: ['workspace-project', projectId],
    queryFn: () => projectsApi.getById(projectId),
    enabled: Boolean(projectId),
    retry: false,
  });
  const projectLink = !project.isError && project.data?.organization_id === org
    ? `/app/${encodeURIComponent(org)}/projects/by-id/${encodeURIComponent(projectId)}#team-access`
    : undefined;
  return (
    <>
      {isError && (
        <ReadError message="Could not load team access" retry={() => { void refetch(); }} fetching={isFetching} />
      )}
      {(!isError || (access?.length ?? 0) > 0) && <AccessSection access={access} projectLink={projectLink} />}
    </>
  );
}

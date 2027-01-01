import { useState } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '@/api/client';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { toast } from '@/lib/toast';
import { ReadError } from '@/components/layout/ReadError';
import { Tag, Plus, X, Loader2 } from 'lucide-react';

interface TagBinding {
  key: string;
  value: string;
}

/**
 * ProjectTags renders a project's key/value tag bindings (TFE-compatible) with add/remove editing.
 * Workspaces in the project inherit these tags. Data fetching uses React Query (no raw useEffect).
 */
export function ProjectTags({ projectId, orgName }: { projectId: string; orgName: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState({ key: '', value: '' });

  const tagKey = ['projectTags', projectId];
  const { data: tags = [], isPending, isError, isFetching, refetch } = useQuery({
    queryKey: tagKey,
    queryFn: () => projectsApi.getTags(projectId),
    enabled: !!projectId,
  });

  const mutation = useMutation({
    mutationKey: tagKey,
    mutationFn: (next: TagBinding[]) => projectsApi.setTags(projectId, next),
    onError: (error) => { toast.error(error instanceof Error ? error.message : 'Could not save tags'); },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaceEffectiveTags'] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces', orgName] });
      return queryClient.invalidateQueries({ queryKey: tagKey });
    },
  });
  const isSaving = useIsMutating({ mutationKey: tagKey }) > 0;
  const editingDisabled = isSaving || isFetching;

  const addTag = () => {
    const key = draft.key.trim();
    if (!key || editingDisabled) return;
    const next = [...tags.filter(t => t.key !== key), { key, value: draft.value.trim() }];
    mutation.mutate(next, { onSuccess: () => {
      setDraft(current => current.key === draft.key && current.value === draft.value ? { key: '', value: '' } : current);
    } });
  };

  const removeTag = (key: string) => {
    if (editingDisabled) return;
    mutation.mutate(tags.filter(t => t.key !== key));
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 dark:bg-black/10 backdrop-blur-sm p-6">
      <div className="flex items-center gap-2 mb-4">
        <Tag className="h-5 w-5 text-purple-500" />
        <h3 className="text-lg font-semibold">Tags</h3>
        <span className="text-sm text-muted-foreground">- workspaces in this project inherit these</span>
      </div>

      {isPending ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading tags…</div>
      ) : isError ? (
        <ReadError message="Could not load tags" retry={() => { void refetch(); }} fetching={isFetching} />
      ) : (
        <>
          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-2 mb-4">
              {tags.map(t => (
                <span
                  key={t.key}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-500/15 to-blue-500/15 border border-purple-500/20 px-3 py-1.5 text-sm"
                >
                  <span className="font-medium">{t.key}</span>
                  {t.value && <span className="text-muted-foreground">= {t.value}</span>}
                  <button
                    type="button"
                    aria-label={`Remove tag ${t.key}`}
                    disabled={editingDisabled}
                    onClick={() => { removeTag(t.key); }}
                    className="ml-1 rounded-full p-0.5 hover:bg-red-500/20 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground mb-4">No tags yet. Add one below to organize this project and its workspaces.</p>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              placeholder="key (e.g. env)"
              value={draft.key}
              onChange={e => { setDraft({ ...draft, key: e.target.value }); }}
              onKeyDown={e => { if (e.key === 'Enter') { addTag(); } }}
              className="sm:max-w-[200px]"
              aria-label="Tag key"
            />
            <Input
              placeholder="value (e.g. prod)"
              value={draft.value}
              onChange={e => { setDraft({ ...draft, value: e.target.value }); }}
              onKeyDown={e => { if (e.key === 'Enter') { addTag(); } }}
              className="sm:max-w-[200px]"
              aria-label="Tag value"
            />
            <GradientButton
              ramp="app" emphasis="secondary"
              type="button"
              onClick={() => { addTag(); }}
              disabled={!draft.key.trim() || editingDisabled}
              className="w-auto gap-1.5"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add tag
            </GradientButton>
          </div>
        </>
      )}
    </div>
  );
}

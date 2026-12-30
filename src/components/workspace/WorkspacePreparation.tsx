// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { preparationApi, type PreparationSettings, type PreparationTool } from '@/api/client';
import { BrandIcon } from '@/components/brand/BrandIcon';
import { RunImageSelect } from '@/components/settings/RunPlacementFields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useRunImages } from '@/hooks/useRunPlacement';
import { brandById } from '@/lib/brands';
import { runImageLabel } from '@/lib/runPlacement';
import { toast } from '@/lib/toast';

const NO_TOOL = 'none';
const NO_TOOL_LABEL = 'OpenTofu configuration';

const toolsQuery = { queryKey: ['preparationTools'], queryFn: () => preparationApi.tools() };
const settingsQuery = (workspaceId: string) => ({ queryKey: ['workspacePreparation', workspaceId], queryFn: () => preparationApi.settings(workspaceId) });

/** The tool's mark and name, for a page header; nothing for a workspace without a tool. */
export function WorkspaceToolFact({ workspaceId }: { workspaceId: string }) {
  const { data: settings } = useQuery(settingsQuery(workspaceId));
  if (!settings?.tool) return null;
  return (
    <div className="flex items-center gap-1.5 text-muted-foreground whitespace-nowrap">
      <ToolName id={settings.tool} />
    </div>
  );
}

/** The mark and name of a generator tool. */
export function ToolName({ id }: { id: string }) {
  const { data: tools } = useQuery(toolsQuery);
  const brand = brandById(id);
  return (
    <span className="flex items-center gap-1.5">
      {brand && <BrandIcon brand={brand} className="text-base" />}
      {tools?.find(t => t.id === id)?.name ?? id}
    </span>
  );
}

/** The generator tool of a workspace: what runs before each plan, and the dialog that sets it. */
export function WorkspacePreparation({ orgName, workspaceId, canEdit }: { orgName: string; workspaceId: string; canEdit: boolean }) {
  const settings = useQuery(settingsQuery(workspaceId));
  const tools = useQuery(toolsQuery);
  const { data: images } = useRunImages(orgName);
  const [editing, setEditing] = useState(false);
  // An API without generator tools has no such route.
  if (settings.error && 'status' in settings.error && settings.error.status === 404) return null;
  const data = settings.data;
  const failure = settings.error ?? tools.error;

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <div className="text-muted-foreground">Generator tool</div>
        {canEdit && data && tools.data && (
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" aria-label="Edit generator tool" onClick={() => { setEditing(true); }}>
            Edit
          </Button>
        )}
      </div>
      {failure ? (
        <div role="status" className="space-y-1">
          <p className="text-destructive">{failure.message}</p>
          <Button variant="outline" size="sm" onClick={() => { void settings.refetch(); void tools.refetch(); }}>Try again</Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Loading the generator tool"><Skeleton className="h-4 w-40" /></div>
      ) : !data.tool ? (
        <>
          <div>{NO_TOOL_LABEL}</div>
          <div className="text-xs text-muted-foreground mt-1">The repository&apos;s files run as they are.</div>
        </>
      ) : (
        <>
          <ToolName id={data.tool} />
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Directory</dt>
            <dd className="font-mono wrap-anywhere">{data.directory || '.'}</dd>
            <dt className="text-muted-foreground">Command</dt>
            <dd className="font-mono wrap-anywhere">{data.command || data.resolvedCommand || 'Default for the language'}</dd>
            <dt className="text-muted-foreground">Image</dt>
            <dd className="wrap-anywhere">{data.runImageId ? runImageLabel(images, data.runImageId) : data.resolvedImage || 'Default for the language'}</dd>
          </dl>
        </>
      )}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generator tool</DialogTitle>
            <DialogDescription>A tool that generates the OpenTofu configuration before each plan.</DialogDescription>
          </DialogHeader>
          {/* Mounted fresh on each open, so the form starts from the saved settings. */}
          {editing && data && tools.data && (
            <PreparationForm orgName={orgName} workspaceId={workspaceId} saved={data} tools={tools.data} onDone={() => { setEditing(false); }} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PreparationForm({ orgName, workspaceId, saved, tools, onDone }: {
  orgName: string;
  workspaceId: string;
  saved: PreparationSettings;
  tools: PreparationTool[];
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [tool, setTool] = useState(saved.tool);
  const [directory, setDirectory] = useState(saved.directory);
  const [command, setCommand] = useState(saved.command);
  const [runImageId, setRunImageId] = useState(saved.runImageId);
  const own = tools.find(t => t.id === tool)?.needsOwnSettings === true;
  const save = useMutation({
    mutationFn: () => preparationApi.update(workspaceId, tool ? { tool, directory, command, runImageId } : { tool: '', directory: '', command: '', runImageId: '' }),
    onSuccess: next => {
      client.setQueryData(settingsQuery(workspaceId).queryKey, next);
      onDone();
      toast.success('Generator tool saved');
    },
  });
  const incomplete = own && (!command.trim() || !runImageId);

  return (
    <form
      className="space-y-4"
      onSubmit={e => {
        e.preventDefault();
        if (!incomplete && !save.isPending) save.mutate();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="preparation-tool">Tool</Label>
        <Select value={tool || NO_TOOL} onValueChange={v => { setTool(v === NO_TOOL ? '' : v); save.reset(); }}>
          <SelectTrigger id="preparation-tool" aria-label="Tool"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_TOOL}>{NO_TOOL_LABEL}</SelectItem>
            {tools.map(t => (
              <SelectItem key={t.id} value={t.id}>{t.needsOwnSettings ? 'Another tool that generates OpenTofu' : t.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {tool && (
        <>
          <Field label="Directory" hint="Where the command starts">
            <Input id="preparation-directory" value={directory} placeholder="." onChange={e => { setDirectory(e.target.value); save.reset(); }} />
          </Field>
          <Field label="Command" hint="Runs before each plan, without cloud access, variables or state">
            <Input id="preparation-command" value={command} placeholder={own ? undefined : 'Default for the language'} onChange={e => { setCommand(e.target.value); save.reset(); }} />
          </Field>
          <RunImageSelect
            id="preparation-image"
            orgName={orgName}
            kind="tofu"
            label="Image"
            value={runImageId}
            onChange={v => { setRunImageId(v); save.reset(); }}
            inheritLabel={own ? 'Choose an image' : 'Default for the language'}
          />
        </>
      )}
      {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>Cancel</Button>
        <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={incomplete || save.isPending}>
          {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {save.isPending ? 'Saving...' : 'Save'}
        </GradientButton>
      </DialogFooter>
    </form>
  );
}

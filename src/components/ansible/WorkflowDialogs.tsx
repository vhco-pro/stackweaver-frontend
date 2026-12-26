// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ansibleWorkflowsApi, type AnsibleWorkflow, type CreateWorkflowInput } from '@/api/ansible';
import { changedExtraVars, parseExtraVars } from '@/components/ansible/launch-prompts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldHint } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { refusalsAt } from '@/lib/attributeRefusal';
import type { JsonApiResource } from '@/utils/jsonapi';

/** What was refused, at its field; the summary holds only what belongs to no field. */
interface Refused {
  fields: Partial<Record<'name' | 'description' | 'extra_vars', string>>;
  summary?: string;
}

const variablesError = (text: string): string | undefined => {
  try {
    parseExtraVars(text);
    return undefined;
  } catch (err: unknown) {
    return err instanceof Error ? err.message : 'Invalid extra variables';
  }
};

/** What the create and edit dialogs of a workflow both set. */
export interface WorkflowSettings {
  name: string;
  description: string;
  allow_simultaneous: boolean;
  ask_variables_on_launch: boolean;
}

interface WorkflowSettingsFieldsProps {
  /** Prefixes the control ids, so the create and edit dialogs never share one. */
  idPrefix: string;
  value: WorkflowSettings;
  onChange: (value: WorkflowSettings) => void;
  errors?: { name?: string; description?: string };
}

/** The name, description and options of a workflow, shared by its create and edit dialogs. */
export function WorkflowSettingsFields({ idPrefix, value, onChange, errors }: WorkflowSettingsFieldsProps) {
  const set = (change: Partial<WorkflowSettings>) => { onChange({ ...value, ...change }); };
  return (
    <>
      <Field label="Name" required error={errors?.name}>
        <Input id={`${idPrefix}_name`} value={value.name} onChange={(e) => { set({ name: e.target.value }); }} placeholder="My Workflow" />
      </Field>
      <Field label="Description" error={errors?.description}>
        <Textarea
          id={`${idPrefix}_description`}
          value={value.description}
          onChange={(e) => { set({ description: e.target.value }); }}
          placeholder="Optional description..."
          rows={3}
        />
      </Field>
      <div className="border rounded-lg p-4 space-y-4">
        <h4 className="font-medium text-sm">Options</h4>
        <div className="flex items-center space-x-2">
          <Checkbox
            id={`${idPrefix}_allow_simultaneous`}
            aria-describedby={`${idPrefix}_allow_simultaneous_hint`}
            checked={value.allow_simultaneous}
            onCheckedChange={(checked) => { set({ allow_simultaneous: checked === true }); }}
          />
          <div>
            <Label variant="choice" htmlFor={`${idPrefix}_allow_simultaneous`}>Allow Simultaneous Runs</Label>
            <FieldHint size="sm" id={`${idPrefix}_allow_simultaneous_hint`}>Allow multiple runs at the same time</FieldHint>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <Checkbox
            id={`${idPrefix}_ask_variables`}
            aria-describedby={`${idPrefix}_ask_variables_hint`}
            checked={value.ask_variables_on_launch}
            onCheckedChange={(checked) => { set({ ask_variables_on_launch: checked === true }); }}
          />
          <div>
            <Label variant="choice" htmlFor={`${idPrefix}_ask_variables`}>Prompt for Variables</Label>
            <FieldHint size="sm" id={`${idPrefix}_ask_variables_hint`}>A launch may change or add variables only while this is ticked</FieldHint>
          </div>
        </div>
      </div>
    </>
  );
}

/** The workflow's variables as the API's own text, so a number keeps every digit it was stored with. */
const variablesText = (workflow: AnsibleWorkflow) => {
  if (!workflow.extra_vars || !Object.keys(workflow.extra_vars).length) return '';
  return workflow.extra_vars_text ?? JSON.stringify(workflow.extra_vars, null, 2);
};

interface WorkflowDialogProps {
  workflow: AnsibleWorkflow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once the API has accepted the request. */
  onDone: () => void;
}

type WorkflowFormProps = Pick<WorkflowDialogProps, 'workflow' | 'onDone'> & { onCancel: () => void };

/** EditWorkflowDialog changes a workflow's name, description, options and variables. */
export function EditWorkflowDialog({ workflow, open, onOpenChange, onDone }: WorkflowDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[525px] max-h-[90vh] overflow-y-auto">
        {/* The content mounts on every open, so the form starts from the workflow as it is. */}
        <EditWorkflowForm workflow={workflow} onDone={onDone} onCancel={() => { onOpenChange(false); }} />
      </DialogContent>
    </Dialog>
  );
}

function EditWorkflowForm({ workflow, onDone, onCancel }: WorkflowFormProps) {
  const [stored] = useState({
    settings: {
      name: workflow.name,
      description: workflow.description ?? '',
      allow_simultaneous: workflow.allow_simultaneous,
      ask_variables_on_launch: workflow.ask_variables_on_launch,
    },
    variables: variablesText(workflow),
  });
  const [settings, setSettings] = useState<WorkflowSettings>(stored.settings);
  const [variables, setVariables] = useState(stored.variables);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<Refused>({ fields: {} });

  const handleSave = async () => {
    const fields: Refused['fields'] = {};
    if (!settings.name.trim()) fields.name = 'Name is required';
    const invalid = variables === stored.variables ? undefined : variablesError(variables);
    if (invalid) fields.extra_vars = invalid;
    setRefused({ fields });
    if (Object.keys(fields).length) return;
    setSaving(true);
    try {
      // Only what changed is sent. The API checks new variables against every template the
      // workflow runs, which an edit of the name alone does not need.
      const patch: Partial<CreateWorkflowInput> = {};
      if (settings.name !== stored.settings.name) patch.name = settings.name;
      if (settings.description !== stored.settings.description) patch.description = settings.description;
      if (settings.allow_simultaneous !== stored.settings.allow_simultaneous) patch.allow_simultaneous = settings.allow_simultaneous;
      if (settings.ask_variables_on_launch !== stored.settings.ask_variables_on_launch) {
        patch.ask_variables_on_launch = settings.ask_variables_on_launch;
      }
      if (variables !== stored.variables) {
        // The text itself goes, so a number keeps every digit that was typed.
        patch.extra_vars = variables.trim() || '{}';
      }
      if (Object.keys(patch).length) await ansibleWorkflowsApi.update(workflow.id, patch);
      onDone();
    } catch (err: unknown) {
      setRefused(refusalsAt(err, { name: 'name', description: 'description', 'extra-vars': 'extra_vars' }, 'Failed to update workflow template'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit Workflow Template</DialogTitle>
        <DialogDescription>Change the workflow&apos;s settings and the variables it gives every node.</DialogDescription>
      </DialogHeader>
      <fieldset disabled={saving} className="min-w-0 space-y-4 py-4">
        <WorkflowSettingsFields idPrefix="edit_workflow" value={settings} onChange={setSettings} errors={refused.fields} />
        <Field label="Extra Variables (JSON, optional)" error={refused.fields.extra_vars}>
          <Textarea
            id="edit_workflow_extra_vars"
            value={variables}
            onChange={(e) => { setVariables(e.target.value); }}
            placeholder='{"key": "value"}'
            rows={4}
            mono
          />
        </Field>
      </fieldset>
      {refused.summary && <FieldError>{refused.summary}</FieldError>}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleSave(); }} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Save Changes
        </GradientButton>
      </DialogFooter>
    </>
  );
}

type LaunchWorkflowDialogProps = Omit<WorkflowDialogProps, 'onDone'> & {
  /** Called with the run that the launch created. */
  onDone: (run: JsonApiResource) => void;
};

/** LaunchWorkflowDialog launches a workflow that prompts for variables. */
export function LaunchWorkflowDialog({ workflow, open, onOpenChange, onDone }: LaunchWorkflowDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <LaunchWorkflowForm workflow={workflow} onDone={onDone} onCancel={() => { onOpenChange(false); }} />
      </DialogContent>
    </Dialog>
  );
}

function LaunchWorkflowForm({ workflow, onDone, onCancel }: Pick<LaunchWorkflowDialogProps, 'workflow' | 'onDone'> & { onCancel: () => void }) {
  const [variables, setVariables] = useState(variablesText(workflow));
  const [launching, setLaunching] = useState(false);
  const [refused, setRefused] = useState<Refused>({ fields: {} });

  const handleLaunch = async () => {
    const invalid = variablesError(variables);
    setRefused({ fields: invalid ? { extra_vars: invalid } : {} });
    if (invalid) return;
    setLaunching(true);
    try {
      const { data: run } = await ansibleWorkflowsApi.launch(workflow.id, changedExtraVars(workflow.extra_vars, parseExtraVars(variables)));
      onDone(run);
    } catch (err: unknown) {
      setRefused(refusalsAt(err, { 'extra-vars': 'extra_vars' }, 'Failed to launch workflow'));
    } finally {
      setLaunching(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Launch Workflow</DialogTitle>
        <DialogDescription>Launch {workflow.name}. Its variables reach every job it runs.</DialogDescription>
      </DialogHeader>
      <fieldset disabled={launching} className="min-w-0 space-y-4 py-4">
        <Field
          label="Extra Variables (JSON, optional)"
          hint="Change or add variables for this launch. One you remove keeps the workflow's value."
          hintSize="sm"
          error={refused.fields.extra_vars}
        >
          <Textarea
            id="launch_workflow_extra_vars"
            value={variables}
            onChange={(e) => { setVariables(e.target.value); }}
            placeholder='{"key": "value"}'
            rows={6}
            mono
          />
        </Field>
      </fieldset>
      {refused.summary && <FieldError>{refused.summary}</FieldError>}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleLaunch(); }} disabled={launching}>
          {launching && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Launch Workflow
        </GradientButton>
      </DialogFooter>
    </>
  );
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ansibleJobTemplatesApi, type AnsibleJob, type AnsibleJobTemplate, type AnsibleTemplateJobType } from '@/api/ansible';
import { changedExtraVars, hasLaunchPrompts, launchPromptsOf, parseExtraVars } from '@/components/ansible/launch-prompts';
import { Button } from '@/components/ui/button';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { refusalsAt } from '@/lib/attributeRefusal';
import { getAnsibleJobFromJsonApi } from '@/utils/ansible-jsonapi';

const KEPT_VARIABLES = 'Change or add variables for this launch. One you remove keeps the template\'s value.';
const NOT_PROMPTED = 'Set by the template, which does not prompt for it.';

/** The attributes of a launch, by the field of the dialog that holds each. */
const FIELD_OF = {
  'job-type': 'job_type',
  'diff-mode': 'diff_mode',
  limit: 'limit',
  tags: 'tags',
  'skip-tags': 'skip_tags',
  'extra-vars': 'extra_vars',
} as const;
type LaunchField = (typeof FIELD_OF)[keyof typeof FIELD_OF];

interface LaunchTemplateDialogProps {
  template: AnsibleJobTemplate;
  /** Whether the API has template job types; without them the dialog shows and sends none (#1376). */
  jobTypesSupported: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the job once the launch is accepted. */
  onLaunched: (job: AnsibleJob) => void;
}

/**
 * LaunchTemplateDialog launches a job template with values for this one launch. A field the
 * template prompts for can be edited; the others show the template's value read-only. The job
 * template page and the template list share it.
 */
export function LaunchTemplateDialog({ open, onOpenChange, ...form }: LaunchTemplateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        {/* The content mounts on every open, so the form starts from the template's values. */}
        <LaunchTemplateForm {...form} onCancel={() => { onOpenChange(false); }} />
      </DialogContent>
    </Dialog>
  );
}

interface LaunchTemplateFormProps extends Pick<LaunchTemplateDialogProps, 'template' | 'jobTypesSupported' | 'onLaunched'> {
  onCancel: () => void;
}

function LaunchTemplateForm({ template, jobTypesSupported, onLaunched, onCancel }: LaunchTemplateFormProps) {
  const own = {
    extra_vars: template.extra_vars ? JSON.stringify(template.extra_vars, null, 2) : '',
    limit: template.limit || '',
    tags: template.tags || '',
    skip_tags: template.skip_tags || '',
  };
  const [values, setValues] = useState(own);
  const [jobType, setJobType] = useState<AnsibleTemplateJobType>(template.job_type ?? 'run');
  const [diffMode, setDiffMode] = useState(template.diff_mode ?? false);
  const [launching, setLaunching] = useState(false);
  // What was refused, at its field; the summary holds only what belongs to no field.
  const [refused, setRefused] = useState<{ fields: Partial<Record<LaunchField, string>>; summary?: string }>({ fields: {} });

  // An API without the prompts takes every value, so every field is open there.
  const supported = hasLaunchPrompts(template);
  const prompts = launchPromptsOf(template);
  const prompted = {
    extra_vars: !supported || prompts.ask_variables_on_launch,
    limit: !supported || prompts.ask_limit_on_launch,
    tags: !supported || prompts.ask_tags_on_launch,
    skip_tags: !supported || prompts.ask_skip_tags_on_launch,
  };

  /** What a field's control needs: its value, and whether it can be edited. */
  const control = (name: keyof typeof own) => ({
    value: prompted[name] ? values[name] : own[name],
    readOnly: !prompted[name],
    className: prompted[name] ? undefined : 'bg-muted text-muted-foreground',
    onChange: (event: { target: { value: string } }) => { setValues({ ...values, [name]: event.target.value }); },
  });
  const hint = (name: keyof typeof own) => (prompted[name] ? undefined : NOT_PROMPTED);

  /** Ties a control outside a Field to its hint and its error. */
  const describedBy = (id: string, isPrompted: boolean, error: string | undefined) => ({
    'aria-describedby': [!isPrompted && `${id}_hint`, error && `${id}_error`].filter(Boolean).join(' ') || undefined,
    'aria-invalid': !!error,
  });

  const handleLaunch = async () => {
    setRefused({ fields: {} });
    let extraVars: Record<string, unknown> | undefined;
    try {
      extraVars = prompted.extra_vars ? parseExtraVars(values.extra_vars) : undefined;
    } catch (err: unknown) {
      setRefused({ fields: { extra_vars: err instanceof Error ? err.message : 'Invalid extra variables' } });
      return;
    }
    setLaunching(true);
    try {
      // A prompted field is sent as it stands: the job runs with what the dialog shows, and one
      // the user emptied drops the template's value instead of silently falling back to it.
      // The job type and diff mode go as shown also when they are not prompted for (#1376): the
      // API accepts the template's own value, and a template changed since the page loaded is
      // refused instead of launched as something the dialog did not show.
      const res = await ansibleJobTemplatesApi.launch(template.id, {
        extra_vars: supported ? changedExtraVars(template.extra_vars, extraVars) : extraVars,
        limit: prompted.limit ? values.limit : undefined,
        tags: prompted.tags ? values.tags : undefined,
        skip_tags: prompted.skip_tags ? values.skip_tags : undefined,
        ...(jobTypesSupported ? { job_type: jobType, diff_mode: diffMode } : {}),
      });
      onLaunched(getAnsibleJobFromJsonApi(res.data));
    } catch (err: unknown) {
      setRefused(refusalsAt(err, FIELD_OF, 'Failed to launch job'));
    } finally {
      setLaunching(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Launch Job</DialogTitle>
        <DialogDescription>
          {supported
            ? 'Launch a job from this template. The values it prompts for can be changed for this launch.'
            : 'Launch a job from this template. You can override the default settings.'}
        </DialogDescription>
      </DialogHeader>
      <fieldset disabled={launching} className="min-w-0 space-y-4 py-4">
        {jobTypesSupported && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="launch_job_type">Job type</Label>
              <Select
                value={jobType}
                onValueChange={(value) => { setJobType(value === 'check' ? 'check' : 'run'); }}
                disabled={!template.ask_job_type_on_launch}
              >
                <SelectTrigger id="launch_job_type" {...describedBy('launch_job_type', !!template.ask_job_type_on_launch, refused.fields.job_type)}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="run">Run</SelectItem>
                  <SelectItem value="check">Check</SelectItem>
                </SelectContent>
              </Select>
              {!template.ask_job_type_on_launch && <FieldHint size="sm" id="launch_job_type_hint">{NOT_PROMPTED}</FieldHint>}
              {refused.fields.job_type && <FieldError id="launch_job_type_error">{refused.fields.job_type}</FieldError>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <Label htmlFor="launch_diff_mode">Diff mode</Label>
                <Switch
                  id="launch_diff_mode"
                  checked={diffMode}
                  onCheckedChange={setDiffMode}
                  disabled={!template.ask_diff_mode_on_launch}
                  {...describedBy('launch_diff_mode', !!template.ask_diff_mode_on_launch, refused.fields.diff_mode)}
                />
              </div>
              {!template.ask_diff_mode_on_launch && <FieldHint size="sm" id="launch_diff_mode_hint">{NOT_PROMPTED}</FieldHint>}
              {refused.fields.diff_mode && <FieldError id="launch_diff_mode_error">{refused.fields.diff_mode}</FieldError>}
            </div>
          </div>
        )}
        <Field label="Limit (optional)" hint={hint('limit')} hintSize="sm" error={refused.fields.limit}>
          <Input id="launch_limit" {...control('limit')} placeholder={prompted.limit ? 'Host pattern (e.g., webservers)' : 'None'} />
        </Field>
        <Field label="Tags (optional)" hint={hint('tags')} hintSize="sm" error={refused.fields.tags}>
          <Input id="launch_tags" {...control('tags')} placeholder={prompted.tags ? 'Comma-separated tags' : 'None'} />
        </Field>
        <Field label="Skip Tags (optional)" hint={hint('skip_tags')} hintSize="sm" error={refused.fields.skip_tags}>
          <Input id="launch_skip_tags" {...control('skip_tags')} placeholder={prompted.skip_tags ? 'Comma-separated tags to skip' : 'None'} />
        </Field>
        <Field
          label="Extra Variables (JSON, optional)"
          hint={hint('extra_vars') ?? (supported ? KEPT_VARIABLES : undefined)}
          hintSize="sm"
          error={refused.fields.extra_vars}
        >
          <Textarea
            id="launch_extra_vars"
            {...control('extra_vars')}
            placeholder={prompted.extra_vars ? '{"key": "value"}' : 'None'}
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
        <GradientButton ramp="app" className="w-auto px-4 py-2" onClick={() => { void handleLaunch(); }} disabled={launching}>
          {launching && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          Launch Job
        </GradientButton>
      </DialogFooter>
    </>
  );
}

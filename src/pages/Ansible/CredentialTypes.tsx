// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useRef, useState, type MouseEvent, type RefObject } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, FileKey, Loader2, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { ansibleCredentialTypesApi, type AnsibleCredentialType, type CredentialTypeInput } from '@/api/ansible';
import { Page, PageDialogContent } from '@/components/layout/Page';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { Textarea } from '@/components/ui/textarea';
import { useCredentialTypes } from '@/hooks/useCredentialTypes';
import { usePermissions } from '@/hooks/usePermissions';
import { refusedAttribute } from '@/lib/attributeRefusal';
import { refreshCredentials } from '@/lib/credentialQueries';
import { formatTypeDocument, memberAt, parseTypeDocument } from '@/lib/credentialTypeDocument';
import { dangerGhostIcon } from '@/lib/surfaces';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const DOCUMENTS = ['inputs', 'injectors'] as const;
type FormField = 'name' | 'description' | (typeof DOCUMENTS)[number];
type FormState = Record<FormField, string>;
/** What is refused, at its field, or at `form` when it is about none of them. */
type FormErrors = Partial<Record<FormField | 'form', string>>;

const EMPTY_FORM: FormState = { name: '', description: '', inputs: '', injectors: '' };

const INPUTS_EXAMPLE = `{
  "fields": [
    { "id": "api_token", "label": "API Token", "secret": true }
  ],
  "required": ["api_token"]
}`;
const INJECTORS_EXAMPLE = `{
  "env": { "MY_CLOUD_TOKEN": "{{ api_token }}" }
}`;

const formOf = (type: AnsibleCredentialType): FormState => ({
  name: type.name,
  description: type.description,
  inputs: formatTypeDocument(type.inputs),
  injectors: formatTypeDocument(type.injectors),
});

const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The request failed.');

const credentialCount = (count: number) => `${count} credential${count === 1 ? '' : 's'}`;

/** The names that one section of a type's injectors sets. */
function injected(type: AnsibleCredentialType, section: 'env' | 'extra_vars' | 'file'): string {
  return Object.keys((type.injectors[section] as Record<string, unknown> | undefined) ?? {}).join(', ');
}

/** What a type asks for and what it gives a job, one line for each kind it has. */
function TypeSummary({ type }: { type: AnsibleCredentialType }) {
  const files = injected(type, 'file');
  const lines: [string, string, boolean][] = [
    ['Fields', (type.inputs.fields ?? []).map((field) => field.label).join(', '), false],
    ['Environment', injected(type, 'env'), true],
    ['Extra variables', injected(type, 'extra_vars'), true],
    ['Files', files === 'template' ? 'One file' : files.replaceAll('template.', ''), files !== 'template'],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {lines.filter(([, value]) => value !== '').map(([name, value, mono]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className={cn('min-w-0 break-words', mono && 'font-mono text-[13px]')}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * CredentialTypes lists the credential types an organization defines (#991): the fields a credential of
 * the type has, and how their values reach a job. Both are AWX's documents, unchanged.
 */
export default function CredentialTypes() {
  const { orgName = '' } = useParams<{ orgName: string }>();
  const { canManageAnsible } = usePermissions(orgName);
  const queryClient = useQueryClient();
  const { types, denied, isLoading, isError, refetch } = useCredentialTypes(orgName);

  const [dialog, setDialog] = useState<{ type?: AnsibleCredentialType } | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [deleting, setDeleting] = useState<AnsibleCredentialType | null>(null);
  const inputsRef = useRef<HTMLTextAreaElement>(null);
  const injectorsRef = useRef<HTMLTextAreaElement>(null);
  // Neither dialog has a trigger that Radix knows, so the button that opened one is kept here. After a
  // delete it is gone, and the button that adds a type is there with and without a list.
  const openerRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusOpener = (event: Event) => {
    event.preventDefault();
    (openerRef.current?.isConnected ? openerRef : addRef).current?.focus();
  };
  const editors: Record<(typeof DOCUMENTS)[number], RefObject<HTMLTextAreaElement | null>> = { inputs: inputsRef, injectors: injectorsRef };

  const editing = dialog?.type;
  const inUse = editing?.credential_count ?? 0;
  const refresh = () => refreshCredentials(queryClient, orgName);

  const save = useMutation({
    // An answer can arrive after its dialog was closed. It changes nothing in one that was opened since.
    mutationFn: ({ input, sentFrom }: { input: CredentialTypeInput; sentFrom: typeof dialog }) =>
      (sentFrom?.type ? ansibleCredentialTypesApi.update(sentFrom.type.id, input) : ansibleCredentialTypesApi.create(orgName, input)),
    onSuccess: (_, { sentFrom }) => {
      toast.success(sentFrom?.type ? 'Credential type saved' : 'Credential type created');
      setDialog((open) => (open === sentFrom ? null : open));
      void refresh();
    },
    onError: (error: unknown, { sentFrom }) => {
      if (dialog !== sentFrom) {
        toast.error(messageOf(error));
        void refresh();
        return;
      }
      const [attribute, ...member] = refusedAttribute(error)?.split('/') ?? [];
      const document = DOCUMENTS.find((name) => name === attribute);
      if (document) {
        const place = memberAt(form[document], member.join('/'));
        setErrors({ [document]: place ? `${place.path} (line ${place.line}): ${messageOf(error)}` : messageOf(error) });
        editors[document].current?.focus();
        if (place) editors[document].current?.setSelectionRange(place.start, place.end);
      } else {
        setErrors({ [attribute === 'name' || attribute === 'description' ? attribute : 'form']: messageOf(error) });
      }
      void refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => ansibleCredentialTypesApi.delete(id),
    onSuccess: async (_, id) => {
      // The dialog closes once the list is without the type, so that the focus finds a control that stays.
      await refresh();
      toast.success('Credential type deleted');
      setDeleting((asked) => (asked?.id === id ? null : asked));
    },
    onError: refresh,
  });

  const open = (event: MouseEvent<HTMLButtonElement>, type?: AnsibleCredentialType) => {
    openerRef.current = event.currentTarget;
    setForm(type ? formOf(type) : EMPTY_FORM);
    setErrors({});
    save.reset();
    setDialog({ type });
  };

  const edit = (field: FormField) => (event: { target: { value: string } }) => {
    setForm({ ...form, [field]: event.target.value });
    setErrors({ ...errors, [field]: undefined, form: undefined });
  };

  const submit = () => {
    const input: CredentialTypeInput = { name: form.name.trim(), description: form.description };
    const refused: FormErrors = {};
    const before = editing && formOf(editing);
    for (const document of DOCUMENTS) {
      if (before?.[document] === form[document]) continue;
      const parsed = parseTypeDocument(form[document]);
      if (parsed.error !== undefined) refused[document] = parsed.error;
      else input[document] = parsed.value;
    }
    setErrors(refused);
    if (Object.keys(refused).length === 0) save.mutate({ input, sentFrom: dialog });
  };

  const addAction = types && canManageAnsible ? (
    <GradientButton ref={addRef} ramp="app" onClick={(event) => { open(event); }} className="w-auto px-4 py-2">
      <Plus className="h-4 w-4 mr-2" />
      New credential type
    </GradientButton>
  ) : undefined;

  let body;
  if (isLoading) {
    body = (
      <div className="space-y-4" data-testid="credential-types-loading">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
    );
  } else if (isError) {
    body = (
      <Surface variant="glass" className="p-6 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
          <AlertCircle className="h-4 w-4" aria-hidden="true" /> Could not load the credential types.
        </span>
        <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>
          <RefreshCw className="h-4 w-4 mr-1" aria-hidden="true" /> Retry
        </Button>
      </Surface>
    );
  } else if (denied) {
    body = (
      <PageEmptyState
        icon={FileKey}
        title="You cannot see the credential types"
        description="Reading them takes permission to read the organization's Ansible resources. Ask someone who manages its teams."
      />
    );
  } else if (!types) {
    body = (
      <PageEmptyState
        icon={FileKey}
        title="Credential types are not available"
        description="This installation does not offer credential types of your own."
      />
    );
  } else if (types.length === 0) {
    body = (
      <PageEmptyState
        icon={FileKey}
        title="No credential types yet"
        description="Define one for a secret the built-in types do not cover. The inputs and injectors of an AWX credential type can be pasted as they are."
        action={addAction}
      />
    );
  } else {
    body = (
      <ul className="space-y-4" aria-label="Credential types">
        {types.map((type) => (
          <Surface variant="glass" as="li" key={type.id} className="p-6" data-testid="credential-type-row">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-60 space-y-3">
                <div>
                  <h2 className="text-lg font-semibold break-words">{type.name}</h2>
                  {type.description && <p className="text-sm text-muted-foreground">{type.description}</p>}
                </div>
                <TypeSummary type={type} />
                <p id={`usage-${type.id}`} className="text-xs text-muted-foreground">
                  {type.credential_count === 0
                    ? 'Not used by a credential.'
                    : `Used by ${credentialCount(type.credential_count)}. While one uses it, its inputs cannot change and it cannot be deleted.`}
                </p>
              </div>
              {canManageAnsible && (
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" size="sm" onClick={(event) => { open(event, type); }} aria-label={`Edit ${type.name}`}>
                    <Settings2 className="h-4 w-4 mr-1" aria-hidden="true" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={cn(dangerGhostIcon, 'h-9 w-9')}
                    onClick={(event) => { openerRef.current = event.currentTarget; remove.reset(); setDeleting(type); }}
                    disabled={type.credential_count > 0}
                    aria-label={`Delete ${type.name}`}
                    aria-describedby={`usage-${type.id}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          </Surface>
        ))}
      </ul>
    );
  }

  return (
    <Page ramp="credentials" className="space-y-8">
      <PageHeader
        icon={FileKey}
        title="Credential Types"
        subtitle="Your own kinds of Ansible credential: their fields, and how the values reach a job"
        backTo={{ to: `/app/${orgName}/settings`, label: 'Back to Settings' }}
        action={addAction}
        listState={isLoading ? 'loading' : isError ? 'error' : types?.length === 0 ? 'empty' : 'ready'}
      />

      {body}

      <Dialog open={dialog !== null} onOpenChange={(next) => { if (!next) setDialog(null); }}>
        <PageDialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" onCloseAutoFocus={focusOpener}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit credential type' : 'New credential type'}</DialogTitle>
            <DialogDescription>
              Inputs and injectors are AWX&apos;s documents. Paste them as AWX shows them, in JSON or YAML.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-4">
            <Field label="Name" required error={errors.name}>
              <Input id="credential-type-name" required value={form.name} onChange={edit('name')} placeholder="My cloud" />
            </Field>
            <Field label="Description" error={errors.description}>
              <Input id="credential-type-description" value={form.description} onChange={edit('description')} />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label="Inputs"
                hintSize="sm"
                hint={inUse > 0
                  ? `${credentialCount(inUse)} ${inUse === 1 ? 'uses' : 'use'} this type, so its inputs cannot change. Delete the credential${inUse === 1 ? '' : 's'} first, or create another type.`
                  : 'The fields a credential of this type has. Everyone who may read the type sees them.'}
                error={errors.inputs}
              >
                <Textarea
                  id="credential-type-inputs" ref={inputsRef} mono rows={14} spellCheck={false}
                  placeholder={INPUTS_EXAMPLE} value={form.inputs} onChange={edit('inputs')} readOnly={inUse > 0}
                />
              </Field>
              <Field
                label="Injectors"
                hintSize="sm"
                hint="How the values reach a job: env, extra_vars and file. A change counts for jobs that start after it."
                error={errors.injectors}
              >
                <Textarea
                  id="credential-type-injectors" ref={injectorsRef} mono rows={14} spellCheck={false}
                  placeholder={INJECTORS_EXAMPLE} value={form.injectors} onChange={edit('injectors')}
                />
              </Field>
            </div>
            {errors.form && <FieldError>{errors.form}</FieldError>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setDialog(null); }}>Cancel</Button>
              <GradientButton ramp="app" type="submit" className="w-auto px-4 py-2" disabled={form.name.trim() === '' || save.isPending}>
                {save.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {editing ? 'Save' : 'Create'}
              </GradientButton>
            </DialogFooter>
          </form>
        </PageDialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => { if (!next) setDeleting(null); }}
        title="Delete credential type"
        description={`Delete "${deleting?.name ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onCloseAutoFocus={focusOpener}
        loading={remove.isPending}
        error={remove.isError ? messageOf(remove.error) : undefined}
        onConfirm={() => { if (deleting) remove.mutate(deleting.id); }}
      />
    </Page>
  );
}

// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The fields of an AWS credential's key, whose stored parts are never shown and are replaced together, and of an
// Azure credential's cloud.

import type { AnsibleCredential } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SecretInput, StoredSecret } from './CredentialConnectionFields';
import type { FieldRefusal } from './credentialConnection';
import { AZURE_CLOUDS, NO_AWS_KEY, type AWSKeyForm } from './cloudCredential';

export function SessionTokenInput(props: Omit<React.ComponentProps<typeof SecretInput>, 'label' | 'noun' | 'hint'>) {
  return (
    <SecretInput
      {...props} label="Session token (optional)" noun="session token"
      hint="Only for a temporary key. Replace it with the key when it expires."
    />
  );
}

/** The key of an existing AWS credential: kept, or replaced with its session token. */
export function StoredAWSKeyFields({ credential, form, onChange, refusal }: {
  credential: AnsibleCredential;
  form: AWSKeyForm;
  onChange: (form: AWSKeyForm) => void;
  refusal?: FieldRefusal;
}) {
  const errorAt = (attribute: string) => (refusal?.attribute === attribute ? refusal.message : undefined);
  if (!form) {
    return (
      <StoredSecret label="Access key" state={credential.has_aws_session_token ? 'With a session token' : 'Without a session token'}>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(NO_AWS_KEY)}>Replace access key</Button>
      </StoredSecret>
    );
  }
  const idError = errorAt('aws-access-key-id');
  return (
    <>
      <Field label="New access key ID" htmlFor="edit-aws-access-key-id" error={idError}>
        <Input
          id="edit-aws-access-key-id" autoComplete="off" value={form.accessKeyId}
          onChange={(e) => onChange({ ...form, accessKeyId: e.target.value })}
          aria-describedby={idError ? 'edit-aws-access-key-id-error' : undefined}
          aria-invalid={idError ? true : undefined}
        />
      </Field>
      <SecretInput
        id="edit-aws-secret-access-key" label="New secret access key" noun="secret access key"
        value={form.secretAccessKey} onChange={(secretAccessKey) => onChange({ ...form, secretAccessKey })}
        error={errorAt('aws-secret-access-key')}
      />
      <SessionTokenInput
        id="edit-aws-session-token" value={form.sessionToken}
        onChange={(sessionToken) => onChange({ ...form, sessionToken })} error={errorAt('aws-session-token')}
      />
      <Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)}>Keep current access key</Button>
    </>
  );
}

/** A select has no empty value, so a credential without a cloud of its own shows this one. */
const NO_CLOUD = 'none';

/** The cloud of an Azure credential; value is empty for none. */
export function AzureCloudField({ id, value, onChange }: {
  id: string;
  value: string;
  onChange: (cloud: string) => void;
}) {
  return (
    <Field label="Cloud (optional)" htmlFor={id} hint="Jobs and inventory syncs receive it as AZURE_CLOUD_ENVIRONMENT. Without it, Azure uses its public cloud unless the launcher sets another.">
      <Select value={value || NO_CLOUD} onValueChange={(cloud) => onChange(cloud === NO_CLOUD ? '' : cloud)}>
        <SelectTrigger id={id} aria-describedby={`${id}-hint`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_CLOUD}>Not set</SelectItem>
          {AZURE_CLOUDS.map((cloud) => <SelectItem key={cloud.value} value={cloud.value}>{cloud.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}

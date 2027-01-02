// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// The fields of a machine credential's key and of the defaults its jobs offer a play: become method,
// become user, become password and SSH port (#1626). A stored key, passphrase or password is never
// shown; the API answers only whether there is one.

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { AnsibleCredential } from '@/api/ansible';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, InputAction } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  BECOME_METHODS,
  KEEP_BECOME_PASSWORD,
  KEEP_KEY,
  type BecomePasswordForm,
  type ConnectionForm,
  type FieldRefusal,
  type KeyForm,
} from './credentialConnection';

const NOT_SET = 'not-set';

function errorAt(refusal: FieldRefusal | undefined, attribute: string): string | undefined {
  return refusal?.attribute === attribute ? refusal.message : undefined;
}

/** The ids that describe a control whose Field was given its id. */
function describedBy(id: string, hint: boolean, error: string | undefined): string | undefined {
  return [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
}

/** A hidden input with a button that shows what was typed; noun names it on that button. */
export function SecretInput({ id, label, noun, required, hint, value, onChange, error }: {
  id: string;
  label: string;
  noun: string;
  required?: boolean;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} required={required} htmlFor={id} hint={hint} hintSize="sm" error={error}>
      <Input
        id={id}
        type={shown ? 'text' : 'password'}
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={describedBy(id, !!hint, error)}
        aria-invalid={error ? true : undefined}
        trailing={
          <InputAction onClick={() => setShown(!shown)} aria-label={`${shown ? 'Hide' : 'Show'} ${noun}`}>
            {shown ? <EyeOff /> : <Eye />}
          </InputAction>
        }
      />
    </Field>
  );
}

/**
 * SecretInput for a secret of several lines, whose line breaks stay in the value.
 */
export function SecretTextarea({ id, label, noun, required, hint, value, onChange, error, placeholder }: React.ComponentProps<typeof SecretInput> & {
  placeholder?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} required={required} htmlFor={id} hint={hint} hintSize="sm" error={error}>
      <Textarea
        id={id}
        mono
        rows={5}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        // Not while it is empty, or the placeholder would be dots too.
        masked={!shown && value !== ''}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={describedBy(id, !!hint, error)}
        aria-invalid={error ? true : undefined}
        trailing={
          <InputAction onClick={() => setShown(!shown)} aria-label={`${shown ? 'Hide' : 'Show'} ${noun}`}>
            {shown ? <EyeOff /> : <Eye />}
          </InputAction>
        }
      />
    </Field>
  );
}

type SecretFieldProps = Omit<React.ComponentProps<typeof SecretInput>, 'noun'>;

export function PassphraseInput(props: SecretFieldProps) {
  return <SecretInput {...props} noun="passphrase" />;
}

export function BecomePasswordInput(props: Omit<SecretFieldProps, 'hint'>) {
  return <SecretInput {...props} noun="become password" hint="Used for whatever account a play becomes, unless the play or host names a password" />;
}

export function PrivateKeyInput({ id, label, value, onChange, error }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field label={label} htmlFor={id} error={error}>
      <Textarea
        id={id}
        mono
        placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
        rows={5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={describedBy(id, false, error)}
        aria-invalid={error ? true : undefined}
      />
    </Field>
  );
}

/** The signed certificate of a private key, which is no secret. */
export function CertificateInput({ id, value, onChange, error }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field
      label="Signed certificate (optional)" htmlFor={id} error={error}
      hint="The line of the key's -cert.pub file, for hosts that trust a certificate authority." hintSize="sm"
    >
      <Textarea
        id={id}
        mono
        placeholder="ssh-ed25519-cert-v01@openssh.com AAAA..."
        rows={3}
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={describedBy(id, true, error)}
        aria-invalid={error ? true : undefined}
      />
    </Field>
  );
}

/** What is stored, and what can be done about it. */
export function StoredSecret({ label, state, error, children }: {
  label: string;
  state: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium">{label}</span>
          <span className="ml-2 text-muted-foreground">{state}</span>
        </p>
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** The key and passphrase of an existing credential: replaced or removed together, or the passphrase alone. */
export function StoredKeyFields({ credential, removable, form, onChange, refusal }: {
  credential: AnsibleCredential;
  /** Whether the credential can log in without its key. */
  removable: boolean;
  form: KeyForm;
  onChange: (form: KeyForm) => void;
  refusal?: FieldRefusal;
}) {
  const keyError = errorAt(refusal, 'ssh-private-key');
  const passphraseError = errorAt(refusal, 'ssh-passphrase');
  const hasKey = credential.has_ssh_private_key;
  if (form.change === 'key') {
    return (
      <>
        <PrivateKeyInput
          id="edit-private-key" label="New private key" value={form.privateKey}
          onChange={(privateKey) => onChange({ ...form, privateKey })} error={keyError}
        />
        <PassphraseInput
          id="edit-key-passphrase" label="Key passphrase (optional)" hint="Leave it empty for a key without one."
          value={form.passphrase} onChange={(passphrase) => onChange({ ...form, passphrase })} error={passphraseError}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(KEEP_KEY)}>
          {hasKey ? 'Keep current key' : 'Add no key'}
        </Button>
      </>
    );
  }
  if (form.change === 'remove-key') {
    return (
      <StoredSecret label="Private key" state="Removed when you save" error={keyError ?? passphraseError}>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(KEEP_KEY)}>Keep key</Button>
      </StoredSecret>
    );
  }
  // A passphrase can be stored without a key, from before the pair was checked. It can only go.
  const hasPassphrase = hasKey || credential.has_ssh_passphrase;
  return (
    <>
      <StoredSecret label="Private key" state={hasKey ? 'Set' : 'Not set'} error={keyError}>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...KEEP_KEY, change: 'key' })}>
          {hasKey ? 'Replace key' : 'Add key'}
        </Button>
        {removable && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...KEEP_KEY, change: 'remove-key' })}>
            Remove key
          </Button>
        )}
      </StoredSecret>
      {hasKey && form.change === 'passphrase' && (
        <>
          <PassphraseInput
            id="edit-key-passphrase" label="New key passphrase" hint="The passphrase that opens the stored key."
            value={form.passphrase} onChange={(passphrase) => onChange({ ...form, passphrase })} error={passphraseError}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(KEEP_KEY)}>Keep current passphrase</Button>
        </>
      )}
      {hasPassphrase && form.change === 'remove-passphrase' && (
        <StoredSecret label="Key passphrase" state="Removed when you save" error={passphraseError}>
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(KEEP_KEY)}>Keep passphrase</Button>
        </StoredSecret>
      )}
      {hasPassphrase && form.change === 'none' && (
        <StoredSecret label="Key passphrase" state={credential.has_ssh_passphrase ? 'Set' : 'Not set'} error={passphraseError}>
          {hasKey && (
            <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...KEEP_KEY, change: 'passphrase' })}>
              {credential.has_ssh_passphrase ? 'Replace passphrase' : 'Add passphrase'}
            </Button>
          )}
          {credential.has_ssh_passphrase && (
            <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...KEEP_KEY, change: 'remove-passphrase' })}>
              Remove passphrase
            </Button>
          )}
        </StoredSecret>
      )}
    </>
  );
}

/** The become password of an existing credential: kept, replaced or removed. */
export function StoredBecomePasswordField({ credential, form, onChange, refusal }: {
  credential: AnsibleCredential;
  form: BecomePasswordForm;
  onChange: (form: BecomePasswordForm) => void;
  refusal?: FieldRefusal;
}) {
  const error = errorAt(refusal, 'become-password');
  const stored = credential.has_become_password;
  const keep = () => onChange(KEEP_BECOME_PASSWORD);
  if (form.change === 'replace') {
    return (
      <>
        <BecomePasswordInput
          id="edit-become-password" label="New become password"
          value={form.password} onChange={(password) => onChange({ ...form, password })} error={error}
        />
        <Button type="button" variant="outline" size="sm" onClick={keep}>
          {stored ? 'Keep current become password' : 'Add no become password'}
        </Button>
      </>
    );
  }
  if (form.change === 'remove') {
    return (
      <StoredSecret label="Become password" state="Removed when you save" error={error}>
        <Button type="button" variant="outline" size="sm" onClick={keep}>Keep become password</Button>
      </StoredSecret>
    );
  }
  return (
    <StoredSecret label="Become password" state={stored ? 'Set' : 'Not set'} error={error}>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange({ change: 'replace', password: '' })}>
        {stored ? 'Replace become password' : 'Add become password'}
      </Button>
      {stored && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ change: 'remove', password: '' })}>
          Remove become password
        </Button>
      )}
    </StoredSecret>
  );
}

/**
 * The defaults the credential offers a play. Each may stay empty, which offers none. becomePassword is
 * the field for that secret, which a new credential and a stored one show differently.
 */
export function ConnectionSettingsFields({ idPrefix, form, onChange, refusal, becomePassword }: {
  idPrefix: string;
  form: ConnectionForm;
  onChange: (form: ConnectionForm) => void;
  refusal?: FieldRefusal;
  becomePassword: React.ReactNode;
}) {
  const ids = { method: `${idPrefix}become-method`, user: `${idPrefix}become-user`, port: `${idPrefix}ssh-port` };
  const errors = {
    method: errorAt(refusal, 'become-method'),
    user: errorAt(refusal, 'ssh-become-user'),
    port: errorAt(refusal, 'ssh-port'),
  };
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-medium">Privilege escalation and port</legend>
      <Field label="Become method" htmlFor={ids.method} error={errors.method}>
        <Select value={form.becomeMethod || NOT_SET} onValueChange={(value) => onChange({ ...form, becomeMethod: value === NOT_SET ? '' : value })}>
          <SelectTrigger
            id={ids.method}
            aria-describedby={describedBy(ids.method, false, errors.method)}
            aria-invalid={errors.method ? true : undefined}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOT_SET}>Not set</SelectItem>
            {BECOME_METHODS.map((method) => <SelectItem key={method} value={method}>{method}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Become user" htmlFor={ids.user} hint="Used when a play escalates and names no user of its own" hintSize="sm" error={errors.user}>
        <Input
          id={ids.user}
          placeholder="None (Ansible's default: root)"
          value={form.becomeUser}
          onChange={(e) => onChange({ ...form, becomeUser: e.target.value })}
          aria-describedby={describedBy(ids.user, true, errors.user)}
          aria-invalid={errors.user ? true : undefined}
        />
      </Field>
      {becomePassword}
      <Field label="SSH port" htmlFor={ids.port} hint="Used for hosts that name no port of their own" hintSize="sm" error={errors.port}>
        <Input
          id={ids.port}
          inputMode="numeric"
          placeholder="None (Ansible's default: 22)"
          value={form.port}
          onChange={(e) => onChange({ ...form, port: e.target.value })}
          aria-describedby={describedBy(ids.port, true, errors.port)}
          aria-invalid={errors.port ? true : undefined}
        />
      </Field>
    </fieldset>
  );
}

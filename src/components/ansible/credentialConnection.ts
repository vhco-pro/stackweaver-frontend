// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What the credential form makes of a machine credential's key and connection settings (#1626): its
// state, what a save sends of it, and how the list words it.

import type { AnsibleCredential, CreateCredentialInput, CredentialType, UpdateCredentialInput } from '@/api/ansible';

/** The capability of the credentials list's meta that says the API has these settings. */
export const CONNECTION_SETTINGS = 'connection-settings';

/** The capability of the credentials list's meta that says the API stores a key's signed certificate. */
export const SSH_CERTIFICATE = 'ssh-certificate';

export const BECOME_METHODS = [
  'sudo', 'su', 'pbrun', 'pfexec', 'dzdo', 'pmrun', 'runas', 'enable', 'doas', 'ksu', 'machinectl',
] as const;

/** Whether a job connects to its hosts with a credential of the type. */
export function isMachineType(type: CredentialType): boolean {
  return type === 'ssh' || type === 'machine-ssh';
}

// normalizePrivateKey repairs a pasted SSH private key so it loads cleanly.
// CRLF and lone-CR line endings (common from browser/Windows pastes) and stray
// surrounding whitespace otherwise make the key fail with "error in libcrypto"
// on the runner. The backend normalizes too; this is a friendlier client-side
// guard applied on submit (not while typing). Empty input is returned as-is.
export function normalizePrivateKey(key: string): string {
  if (!key) return key;
  return key.replace(/\r\n/g, '\n').replace(/\r/g, '').trim() + '\n';
}

/**
 * A new credential's form after its type was changed. What was typed into fields the new type does not
 * have is dropped: it is no longer on the page, and must not be sent or come back.
 */
export function draftForType(form: CreateCredentialInput, type: CredentialType): CreateCredentialInput {
  const draft: CreateCredentialInput = { name: form.name, description: form.description, project_id: form.project_id, type };
  if (isMachineType(type) || type === 'registry') draft.username = form.username;
  if (isMachineType(type)) {
    draft.ssh_private_key = form.ssh_private_key;
    draft.ssh_key_passphrase = form.ssh_key_passphrase;
    draft.ssh_certificate = form.ssh_certificate;
    draft.become_password = form.become_password;
  }
  return draft;
}

/** A message for the field of one API attribute. */
export interface FieldRefusal {
  attribute: string;
  message: string;
}

export interface ConnectionForm {
  /** Empty for none, like the user and the port. */
  becomeMethod: string;
  becomeUser: string;
  /** As typed, so that text that is no port can be refused rather than dropped. */
  port: string;
}

export const NO_CONNECTION_SETTINGS: ConnectionForm = { becomeMethod: '', becomeUser: '', port: '' };

export function connectionFormOf(credential: AnsibleCredential): ConnectionForm {
  return {
    becomeMethod: credential.become_method ?? '',
    becomeUser: credential.ssh_become_user ?? '',
    port: credential.ssh_port ? String(credential.ssh_port) : '',
  };
}

/**
 * What an edit does to the stored key: nothing, a new key with its passphrase, the passphrase alone, or
 * the removal of the key with its passphrase.
 */
export interface KeyForm {
  change: 'none' | 'key' | 'passphrase' | 'remove-passphrase' | 'remove-key';
  privateKey: string;
  passphrase: string;
}

export const KEEP_KEY: KeyForm = { change: 'none', privateKey: '', passphrase: '' };

/** What an edit does to the stored become password. */
export interface BecomePasswordForm {
  change: 'none' | 'replace' | 'remove';
  password: string;
}

export const KEEP_BECOME_PASSWORD: BecomePasswordForm = { change: 'none', password: '' };

/**
 * Whether the stored key may be removed: only a machine-ssh credential logs in with a password, the
 * stored one or the one this edit gives it.
 */
export function canRemoveKey(credential: AnsibleCredential, newPassword: string): boolean {
  return credential.type === 'machine-ssh' && !!credential.has_ssh_private_key && (!!credential.has_password || newPassword !== '');
}

/** Why the form cannot be sent, at the field to correct; undefined when it can. */
export function refusalOf(
  connection: ConnectionForm, key: KeyForm = KEEP_KEY, becomePassword: BecomePasswordForm = KEEP_BECOME_PASSWORD,
): FieldRefusal | undefined {
  const port = connection.port.trim();
  if (port !== '' && !(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) {
    return { attribute: 'ssh-port', message: 'Enter a port from 1 to 65535.' };
  }
  if (key.change === 'key' && key.privateKey.trim() === '') {
    return { attribute: 'ssh-private-key', message: 'Paste the new private key, or keep the current one.' };
  }
  if (key.change === 'passphrase' && key.passphrase === '') {
    return { attribute: 'ssh-passphrase', message: 'Enter the passphrase, or keep the current one.' };
  }
  if (becomePassword.change === 'replace' && becomePassword.password === '') {
    return { attribute: 'become-password', message: 'Enter the become password, or keep the current one.' };
  }
  return undefined;
}

type ConnectionInput = Pick<UpdateCredentialInput, 'become_method' | 'ssh_become_user' | 'ssh_port'>;

/** The settings that differ from before, and nothing for the others. */
export function changedConnection(form: ConnectionForm, before: ConnectionForm = NO_CONNECTION_SETTINGS): ConnectionInput {
  const changed: ConnectionInput = {};
  if (form.becomeMethod !== before.becomeMethod) changed.become_method = form.becomeMethod;
  if (form.becomeUser.trim() !== before.becomeUser) changed.ssh_become_user = form.becomeUser.trim();
  if (form.port.trim() !== before.port) changed.ssh_port = form.port.trim() === '' ? null : Number(form.port.trim());
  return changed;
}

/**
 * The key and passphrase an edit sends. A new key goes with its passphrase, empty when it has none and
 * the credential still holds the passphrase of the old one, which would not open it.
 */
export function changedKey(form: KeyForm, credential: AnsibleCredential): Pick<UpdateCredentialInput, 'ssh_private_key' | 'ssh_key_passphrase'> {
  switch (form.change) {
    case 'key':
      return form.passphrase !== '' || credential.has_ssh_passphrase
        ? { ssh_private_key: form.privateKey, ssh_key_passphrase: form.passphrase }
        : { ssh_private_key: form.privateKey };
    case 'passphrase':
      return { ssh_key_passphrase: form.passphrase };
    case 'remove-key':
      return { ssh_private_key: '', ssh_key_passphrase: '' };
    case 'remove-passphrase':
      return { ssh_key_passphrase: '' };
    default:
      return {};
  }
}

/** The certificate an edit shows: the one typed, or else the stored one while its key is kept. */
export function shownCertificate(typed: string | undefined, key: KeyForm, credential: AnsibleCredential): string {
  if (key.change === 'remove-key') return '';
  return typed ?? (key.change === 'key' ? '' : credential.ssh_certificate ?? '');
}

/** The certificate an edit sends: the one shown, when the credential holds another or none. */
export function changedCertificate(
  typed: string | undefined, key: KeyForm, credential: AnsibleCredential,
): Pick<UpdateCredentialInput, 'ssh_certificate'> {
  const shown = shownCertificate(typed, key, credential).trim();
  return shown === (credential.ssh_certificate ?? '') ? {} : { ssh_certificate: shown };
}

/** The become password an edit sends: a new one, an empty one that removes it, or none. */
export function changedBecomePassword(form: BecomePasswordForm): Pick<UpdateCredentialInput, 'become_password'> {
  if (form.change === 'none') return {};
  return { become_password: form.change === 'replace' ? form.password : '' };
}

/** The settings a credential applies, in words. */
export function describeConnection(credential: AnsibleCredential): string {
  const parts = [
    credential.ssh_become_user && `become user ${credential.ssh_become_user}`,
    credential.become_method && `become method ${credential.become_method}`,
    credential.ssh_port && `port ${credential.ssh_port}`,
  ].filter((part): part is string => !!part);
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { vcsConnectionsApi, type GitAuthMethod, type GitCredentialSettings, type GitHostKeys, type VCSConnection } from '@/api/client';
import { PageDialogContent } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldHint } from '@/components/ui/field';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { splitGitCloneAddress } from '@/lib/vcs';

export type GitConnectionAction = 'connect' | 'replace' | 'test' | 'activate' | 'show-key';

interface Props {
  organization: string;
  connection?: VCSConnection;
  action: GitConnectionAction;
  onClose: () => void;
  onChange: () => void;
}

const builtInHosts = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'ssh.dev.azure.com']);
const testFailure: Record<string, string> = {
  auth: 'The server refused the credential.',
  host_key: 'The server did not present a trusted SSH host key.',
  certificate: 'The server certificate could not be verified.',
  address_refused: 'The Git server address is outside the allowed network policy.',
  not_found: 'The server did not find the repository.',
  rate_limited: 'The Git server is rate limiting requests.',
  network: 'The Git server could not be reached.',
};

function builtInKeys(address: string): boolean {
  const host = /^(?:ssh:\/\/)?[^\s/@:]+@([\w.-]+)(?::([^/]*))?/.exec(address);
  return !!host?.[1] && builtInHosts.has(host[1].toLowerCase()) &&
    (!address.startsWith('ssh://') || !host[2] || host[2] === '22');
}

export function GitConnectionDialog({ organization, connection, action, onClose, onChange }: Props) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState(connection?.url ?? '');
  const [auth, setAuth] = useState<GitAuthMethod>(connection?.['auth-method'] ?? 'token');
  const [generate, setGenerate] = useState(true);
  const [username, setUsername] = useState(connection?.username ?? '');
  const [token, setToken] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [knownHosts, setKnownHosts] = useState(connection?.['known-hosts'] ?? '');
  const [ca, setCA] = useState(connection?.['ca-certificate'] ?? '');
  const [repo, setRepo] = useState('');
  const [scan, setScan] = useState<GitHostKeys>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<VCSConnection>();
  const [mode, setMode] = useState(action);
  const [copied, setCopied] = useState(false);
  const current = saved ?? connection;
  const ssh = auth === 'ssh_key';
  const form = mode === 'connect' || mode === 'replace';
  const generating = form && ssh && generate;
  const replacing = mode === 'replace';
  const needsTrust = mode === 'connect' && ssh && !builtInKeys(address.trim());
  const hostKeys = scan ? (confirmed ? scan['known-hosts'] : '') : knownHosts.trim();
  const canSave = !busy && (form
    ? (replacing || (name.trim() && address.trim())) &&
      (!ssh || (!scan || confirmed)) && (!needsTrust || hostKeys) &&
      (generating || (repo.trim() && (!ssh || privateKey.trim() || replacing) && (auth !== 'token' || token || replacing)))
    : !!repo.trim());
  const publicKey = mode === 'activate' ? current?.['pending-public-key'] : current?.['public-key'];
  const heading = {
    connect: 'Connect Generic Git', replace: 'Replace credential', test: 'Test connection',
    activate: 'Activate SSH key', 'show-key': 'SSH public key',
  }[mode];

  function changeAddress(value: string) {
    setAddress(value);
    setScan(undefined);
    setConfirmed(false);
    setKnownHosts('');
    if (value.startsWith('https://')) setAuth(auth === 'ssh_key' ? 'token' : auth);
    if (value.startsWith('ssh://') || /^[\w.-]+@[\w.-]+:/.test(value)) setAuth('ssh_key');
  }

  async function fetchHostKeys() {
    setBusy(true);
    setError('');
    setScan(undefined);
    setConfirmed(false);
    try {
      setScan(await vcsConnectionsApi.scanGitHostKeys(organization, address.trim()));
    } catch {
      setError('Could not fetch SSH host keys. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (form) {
        const credentials: GitCredentialSettings = {};
        if (generating) {
          credentials['generate-key'] = true;
        } else {
          credentials['test-repository'] = repo.trim();
          if (auth === 'token') {
            if (!replacing || username !== current?.username) credentials.username = username.trim();
            if (token) credentials.token = token;
          }
          if (ssh && privateKey.trim()) {
            credentials['private-key'] = privateKey.trim();
            if (passphrase) credentials.passphrase = passphrase;
          }
          if (!ssh && ca.trim() !== (current?.['ca-certificate'] ?? '')) {
            if (ca.trim()) credentials['ca-certificate'] = ca.trim();
            else credentials['ca-certificate'] = null;
          }
        }
        if (ssh && hostKeys && (!replacing || (!generating && hostKeys !== current?.['known-hosts']))) {
          credentials['known-hosts'] = hostKeys;
        }
        const updated = replacing && current
          ? await vcsConnectionsApi.updateGit(current.id, credentials)
          : await vcsConnectionsApi.createGit(organization, { ...credentials, account_name: name.trim(), url: address.trim(), 'auth-method': auth });
        setToken('');
        setPrivateKey('');
        setPassphrase('');
        setSaved(updated);
        onChange();
        if (generating) setMode(replacing ? 'activate' : 'test');
        else onClose();
      } else if (current) {
        const result = mode === 'activate'
          ? await vcsConnectionsApi.activateGitKey(current.id, repo.trim())
          : await vcsConnectionsApi.testGit(current.id, repo.trim());
        if (result.status === 'ok') {
          onChange();
          if (mode === 'activate') {
            setMode('test');
            setSaved({ ...current, 'public-key': current['pending-public-key'], 'pending-public-key': '' });
            setNotice('SSH key activated.');
          } else {
            setNotice(`Connected. Found ${result['branch-count']} ${result['branch-count'] === 1 ? 'branch' : 'branches'}.`);
          }
        } else {
          const message = testFailure[result['error-class']] ?? 'The Git server could not be tested.';
          setError(mode === 'activate' ? `${message} The current key is still in use.` : message);
        }
      }
    } catch (failure: unknown) {
      // The API returns fixed or validated errors for these secret-bearing requests.
      setError(failure instanceof Error ? failure.message : 'Could not save the Git connection.');
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    if (!publicKey) return;
    try {
      await navigator.clipboard.writeText(publicKey);
      setCopied(true);
    } catch {
      setError('Could not copy the key. Select and copy the public key text.');
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <PageDialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>
            {mode === 'connect' ? 'These credentials are long-lived. Use a native connection when your Git provider offers one.' :
              mode === 'activate' ? 'The current SSH key is still in use. Install the new public key on the server before activation.' :
                current?.account_name}
          </DialogDescription>
        </DialogHeader>
        {form && (
          <fieldset className="space-y-4" disabled={busy}>
            {mode === 'connect' && <>
              <Field label="Name" htmlFor="git-name">
                <Input id="git-name" value={name} onChange={e => setName(e.target.value)} />
              </Field>
              <Field label="Git server address" htmlFor="git-address">
                <Input id="git-address" value={address} placeholder="https://git.example.com" onChange={e => changeAddress(e.target.value)}
                  onPaste={e => {
                    const pasted = splitGitCloneAddress(e.clipboardData.getData('text').trim());
                    if (pasted) {
                      e.preventDefault();
                      changeAddress(pasted.address);
                      setRepo(pasted.repository);
                    }
                  }} />
              </Field>
              <Field label="Authentication" htmlFor="git-auth">
                <Select value={auth} onValueChange={(value: GitAuthMethod) => setAuth(value)}>
                  <SelectTrigger id="git-auth"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="token">HTTPS token</SelectItem>
                    <SelectItem value="none">Public HTTPS</SelectItem>
                    <SelectItem value="ssh_key">SSH key</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </>}
            {auth === 'token' && <>
              <Field label="Username" htmlFor="git-username">
                <Input id="git-username" value={username} onChange={e => setUsername(e.target.value)} placeholder="git" />
              </Field>
              <Field label={replacing ? 'New token' : 'Token'} htmlFor="git-token">
                <Input id="git-token" type="password" autoComplete="new-password" value={token} onChange={e => setToken(e.target.value)} />
              </Field>
            </>}
            {ssh && <>
              <Field label="SSH credential" htmlFor="git-key-type">
                <Select value={generate ? 'generate' : 'paste'} onValueChange={value => setGenerate(value === 'generate')}>
                  <SelectTrigger id="git-key-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="generate">Generate a key</SelectItem>
                    <SelectItem value="paste">{replacing ? 'Edit settings or paste a key' : 'Paste a private key'}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {!generate && <>
                <Field label="Private key" htmlFor="git-key">
                  <Textarea id="git-key" spellCheck={false} value={privateKey} onChange={e => setPrivateKey(e.target.value)} />
                </Field>
                <Field label="Passphrase" htmlFor="git-passphrase">
                  <Input id="git-passphrase" type="password" autoComplete="new-password" value={passphrase} onChange={e => setPassphrase(e.target.value)} />
                </Field>
              </>}
              {(!replacing || !generate) && (
                <Field label="Known hosts" htmlFor="git-known-hosts">
                  <Textarea id="git-known-hosts" readOnly={!!scan} spellCheck={false} value={scan?.['known-hosts'] ?? knownHosts}
                    onChange={e => { setScan(undefined); setConfirmed(false); setKnownHosts(e.target.value); }} />
                  {builtInKeys(address.trim()) && !scan && !knownHosts && <FieldHint>This server has built-in trusted host keys.</FieldHint>}
                  <Button type="button" variant="outline" disabled={!address.trim() || busy} onClick={() => { void fetchHostKeys(); }}>Fetch host keys</Button>
                  {scan && <>
                    <Button type="button" variant="outline" onClick={() => { setScan(undefined); setKnownHosts(''); setConfirmed(false); }}>Paste host keys instead</Button>
                    <FieldHint>Compare these fingerprints with the ones your Git server administrator publishes.</FieldHint>
                    <dl className="space-y-1 break-all font-mono text-xs">
                      {scan.keys.map(key => <div key={key.fingerprint}><dt>{key.type}</dt><dd>{key.fingerprint}</dd></div>)}
                    </dl>
                    <div className="flex items-center gap-2">
                      <Checkbox id="git-confirm-keys" checked={confirmed} onCheckedChange={value => setConfirmed(value === true)} />
                      <Label htmlFor="git-confirm-keys">The fingerprints match</Label>
                    </div>
                  </>}
                </Field>
              )}
            </>}
            {!ssh && <details>
              <summary className="mb-2 cursor-pointer text-sm font-medium">Advanced</summary>
              <Field label="Certificate authority" htmlFor="git-ca">
                <Textarea id="git-ca" value={ca} onChange={e => setCA(e.target.value)} placeholder="PEM certificate bundle" />
              </Field>
            </details>}
          </fieldset>
        )}
        {publicKey && (mode === 'show-key' || mode === 'activate' || !!saved) && (
          <div role="group" aria-labelledby="git-public-key-label" className="space-y-2">
            <Label id="git-public-key-label">SSH public key</Label>
            {mode !== 'activate' && <FieldHint>Add this public key to the Git server with read access to the repository.</FieldHint>}
            <pre className="whitespace-pre-wrap break-all rounded-md border p-3 text-xs">{publicKey}</pre>
            <Button type="button" variant="outline" onClick={() => { void copyKey(); }}>
              <Copy className="mr-2 size-4" /> {copied ? 'Copied' : 'Copy public key'}
            </Button>
          </div>
        )}
        {mode !== 'show-key' && !generating && (
          <Field label="Repository to test" htmlFor="git-test-repository">
            <Input id="git-test-repository" disabled={busy} value={repo} onChange={e => setRepo(e.target.value)} placeholder="team/repository.git" />
          </Field>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm">{notice}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button>
          {mode !== 'show-key' && <GradientButton ramp="app" type="button" disabled={!canSave} onClick={() => { void submit(); }}>
            {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
            {mode === 'connect' ? 'Save connection' : mode === 'replace' ? generating ? 'Generate new key' : 'Save credential' :
              mode === 'activate' ? 'Activate' : 'Test connection'}
          </GradientButton>}
        </DialogFooter>
      </PageDialogContent>
    </Dialog>
  );
}

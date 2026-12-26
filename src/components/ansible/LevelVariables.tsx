// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Lock } from 'lucide-react';

type Variables = Record<string, unknown>;

/**
 * A value without Ansible's markers, at every depth. Ansible prints a text it will not read as a
 * template as {"__ansible_unsafe": text} and a vaulted one as {"__ansible_vault": ciphertext}.
 */
function withoutMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMarkers);
  if (typeof value !== 'object' || value === null) return value;
  if ('__ansible_vault' in value) return 'Vault-encrypted';
  if ('__ansible_unsafe' in value && typeof value.__ansible_unsafe === 'string') return value.__ansible_unsafe;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withoutMarkers(item)]));
}

/** An inventory variable as text. */
function variableText(value: unknown): string {
  const plain = withoutMarkers(value);
  return typeof plain === 'string' ? plain : JSON.stringify(plain);
}

function VariableList({ label, heading, variables }: { label: string; heading: React.ReactNode; variables: Variables }) {
  return (
    <section aria-label={label} className="min-w-0 space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{heading}</div>
      <dl className="max-h-48 overflow-auto rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs text-foreground">
        {Object.keys(variables).sort().map((name) => (
          <div key={name} className="flex gap-2 py-0.5">
            <dt className="shrink-0 text-muted-foreground">{name}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words">{variableText(variables[name])}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The variables of one level of an inventory (a group, or all hosts): those set by hand and those its
 * syncs set, which are read-only. An API that does not send the synced ones shows the first only.
 */
export function LevelVariables({ level, variables, synced }: { level: string; variables?: Variables; synced?: Variables }) {
  const hasOwn = Object.keys(variables ?? {}).length > 0;
  const hasSynced = Object.keys(synced ?? {}).length > 0;
  if (!hasOwn && !hasSynced) return null;
  return (
    <div className="mt-3 grid gap-3">
      {hasOwn && <VariableList label={`${level}: variables`} heading="Variables" variables={variables ?? {}} />}
      {hasSynced && (
        <VariableList
          label={`${level}: variables from sync`}
          heading={(
            <>
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>From sync</span>
              <span>(read-only)</span>
            </>
          )}
          variables={synced ?? {}}
        />
      )}
    </div>
  );
}

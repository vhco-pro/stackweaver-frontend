---
title: "Verify the audit trail"
description: "Check that an organization's or the platform's audit history is complete and unchanged, and read each verification verdict."
covers:
  - "core/models/audit_*"
  - "backend/internal/api/v2/handlers/audit_verify.go"
  - "backend/internal/services/platformadmin/**"
capabilities: [
  {
    "id": "audit-trail-verification",
    "name": "Audit trail verification",
    "summary": "Check that an organization's or the platform's audit history is complete and unchanged.",
    "area": "platform",
    "availability": "available",
    "limitations": "API only. Verification cannot detect changes made by the database's trusted roles without leaving a record.",
    "evidence": [
      "backend/internal/api/v2/handlers/audit_verify.go",
      "core/models/audit_verify.go",
      "core/models/audit_integrity.go"
    ]
  }
]
---

# Verify the audit trail

Stackweaver records what people and the system do as audit events. Each organization has
its own chain of events, and events outside any organization, such as platform
administration changes, go into the platform chain. Every event carries a hash of the
event before it, and each chain stores its latest event, its head, separately. A
verification reads a chain from its first event to its head and reports whether anything
stored contradicts it.

## Who can verify a chain

| Chain | Who can verify it | Route |
|---|---|---|
| An organization's chain | A member of the organization's owners team, signed in to the browser | `POST /api/v2/organizations/<organization>/audit-events/actions/verify` |
| The platform chain, or any organization's chain | A platform administrator, signed in or with a user token that carries the `platform:admin` scope | `POST /api/v2/admin/audit-events/actions/verify` |

The organization route refuses every API token with `403`, and answers `404` when the
organization does not exist. The administration route answers `404` to anyone who is not a
platform administrator.

The administration route verifies the platform chain by default. Add `?chain=org:<organization id>`
to verify one organization's chain, including the chain of an organization that was
deleted, or `?chain=platform` to name the platform chain. Any other value is refused with
`400`.

## Run a verification

Verification runs through the API. An organization owner signs in to
Stackweaver, opens the browser's developer console on the app's page and runs this, with the
organization's name in place of `my-org`:

```js
await (await fetch('/api/v2/organizations/my-org/audit-events/actions/verify', {
  method: 'POST',
  headers: { 'X-Stackweaver-CSRF': '1' },
})).json();
```

A platform administrator can use `curl` with a user token that carries `platform:admin`:

```bash
curl -s -X POST \
  -H "Authorization: Bearer $STACKWEAVER_TOKEN" \
  "https://stackweaver.example.com/api/v2/admin/audit-events/actions/verify?chain=platform"
```

The answer is an `audit-verifications` resource:

```json
{
  "data": {
    "id": "platform",
    "type": "audit-verifications",
    "attributes": {
      "chain": "platform",
      "verdict": "intact",
      "seq": 0,
      "checked-through": 412
    }
  }
}
```

| Attribute | Meaning |
|---|---|
| `chain` | The chain verified: `platform` or `org:<organization id>`. |
| `verdict` | The result, from the table below. |
| `seq` | The first event the verdict concerns, or `0` when the chain is intact. |
| `checked-through` | The sequence number of the chain's head, or `0` when the chain has no head. |

## Read the verdict

| Verdict | What it means |
|---|---|
| `intact` | Nothing stored contradicts the chain. A chain with no events and no head is also `intact`, with `seq` and `checked-through` both `0`. |
| `head-missing` | The chain has events but no head. |
| `missing` | An event is missing below the head. |
| `truncated` | Events are missing up to the head. |
| `altered` | An event, or the hash it records of the event before it, was changed, or the head no longer matches the events. |
| `extra` | An event exists above the head. |
| `unsupported-version` | An event uses a chain version this release does not know. |

Any verdict other than `intact` means the audit history was changed outside Stackweaver.
Keep the response, stop changes to the database, and compare the chain with your backups
from before `seq`.

## What verification cannot detect

The database refuses ordinary updates and deletes of audit events, and the API logs this
protection, trigger-only protection, when it starts. The refusal does not bind the
database's trusted roles:

- the database superuser;
- the API's database login, which owns the audit tables;
- the owners of the audit schema and of the database.

A trusted role can disable the refusal, change events and their hashes together, and leave
a chain that verifies as `intact`. Limit who holds these roles, and keep backups to compare
against.

## Busy and slow verifications

Each API replica runs at most two verifications at once, and one fewer than
`DATABASE_MAX_OPEN_CONNS` when that is smaller. A verification has half of
`SERVER_WRITE_TIMEOUT` to finish, 15 seconds at the default, or 20 seconds when that
timeout is turned off. When a replica is busy, or a chain is too long to verify in that
time, the route answers `503`. Try again later, or raise `SERVER_WRITE_TIMEOUT` for a very
long chain.

## History from before the audit trail

Audit history recorded before the audit trail was introduced is outside the chains, so a
verification does not cover it. It stays readable:

- Each person sees their own earlier events in their activity feed and recent activity.
- Organization and workspace activity lists show an earlier event only to people who can
  see the whole organization, and only when the event recorded that organization.
- Usage counts include earlier events.

The API marks each earlier event as `pre-chain`. An earlier event that recorded no action is
neither shown nor counted.

## Related

- [Platform administration](platform-administration.md)
- [Environment variables: Database](../../get-started/self-hosting/environment-variables.md#database)
- [Plan and verify an upgrade](../../get-started/self-hosting/upgrading.md)

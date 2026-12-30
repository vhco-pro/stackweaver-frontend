// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import type { Brand } from '@/lib/brands';
import dark from './cdktn-dark.svg';
import light from './cdktn.svg';

/** Fixtures of the generator tools lab. Nothing here talks to an API. */

export type Design = 'recommended' | 'a' | 'b' | 'c';
export type Step = 'repository' | 'stacks' | 'workspace' | 'run';
export type Situation = 'normal' | 'other';

export const TOOL: Brand = { id: 'cdk-terrain', name: 'CDK Terrain', aliases: [], light, dark, usage: 'permitted' };
export const COMMAND = 'npm ci && npx cdktn get && npx cdktn synth';
export const REPOSITORY = 'example-org/platform';

export interface Stack {
  name: string;
  workspace: string;
  reads: string[];
}

/** In the order they run: a stack comes after the stacks it reads from. */
export const STACKS: readonly Stack[] = [
  { name: 'network', workspace: 'network-prod', reads: [] },
  { name: 'database', workspace: 'database-prod', reads: ['network'] },
  { name: 'service', workspace: 'service-prod', reads: ['network', 'database'] },
  { name: 'monitoring', workspace: 'monitoring-prod', reads: [] },
];

export const DESIGNS: Record<Design, { label: string; name: string; idea: string; cost: string }> = {
  recommended: {
    label: 'Recommended', name: 'Recommended',
    idea: 'One dialog, two steps: choose a repository, then choose stacks. The workspace page lists its sibling stacks. Prepare is its own phase, closed when it succeeded. Resources show the name from your code first.',
    cost: 'It takes the two-step dialog and the resource names from A, the list of stacks from B and the closed Prepare step from C. It adds no page.',
  },
  a: {
    label: 'A', name: 'One dialog',
    idea: 'Everything happens in the Create Workspace dialog. The stacks appear under the repository. The workspace page speaks up only when the code changed.',
    cost: 'Fewest screens. The dialog gets long, and afterwards nothing shows which stacks belong together.',
  },
  b: {
    label: 'B', name: 'Repository page',
    idea: 'The repository gets a page of its own with its stacks, their order, its workspaces and its preparations. The run page groups resources by construct.',
    cost: 'Best overview for large repositories. It adds a page and a menu level that plain OpenTofu users never need.',
  },
  c: {
    label: 'C', name: 'Quiet',
    idea: 'The dialog stays as it is and gets one line. You create one workspace, and the others are offered afterwards. Prepare is a line inside the plan.',
    cost: 'Smallest change. Many stacks take many clicks, and a failed Prepare step is easy to miss.',
  },
};

export const STEPS: readonly { value: Step; label: string }[] = [
  { value: 'repository', label: 'Repository' },
  { value: 'stacks', label: 'Stacks' },
  { value: 'workspace', label: 'Workspace' },
  { value: 'run', label: 'Run' },
];

/** The second situation of each step, beside the normal one. */
export const SITUATIONS: Record<Step, { normal: string; other: string }> = {
  repository: { normal: 'Recognized', other: 'Cannot read files' },
  stacks: { normal: 'Found', other: 'Prepare failed' },
  workspace: { normal: 'Up to date', other: 'Code changed' },
  run: { normal: 'Planned', other: 'Prepare failed' },
};

export const PREPARE_LOG = `$ ${COMMAND}
added 214 packages in 6s
Generated typescript constructs in the output directory: .gen
Generated Terraform code for the stacks: network, database, service, monitoring

4 stacks prepared in 12 s
`;

export const PREPARE_ERROR = `$ ${COMMAND}
added 214 packages in 6s
main.ts:42:18 - error TS2339: Property 'subnetIds' does not exist on type 'NetworkStack'.

42     subnetIds: network.subnetIds,
                          ~~~~~~~~~
The command ended with exit code 1
`;

export interface Resource {
  /** The construct's path in the code, without the stack. */
  construct: string;
  address: string;
  provider: string;
  type: string;
}

export const RESOURCES: readonly Resource[] = [
  { construct: 'api/bucket', address: 'aws_s3_bucket.api_bucket_1A2B3C4D', type: 'aws_s3_bucket' },
  { construct: 'api/handler/function', address: 'aws_lambda_function.api_handler_function_9F0E1D2C', type: 'aws_lambda_function' },
  { construct: 'api/handler/role', address: 'aws_iam_role.api_handler_role_5B6A7988', type: 'aws_iam_role' },
  { construct: 'dns/record', address: 'aws_route53_record.dns_record_77665544', type: 'aws_route53_record' },
].map(r => ({ ...r, provider: 'registry.opentofu.org/hashicorp/aws' }));

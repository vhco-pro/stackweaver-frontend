// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

/** Development-only: the failed apply the run phase lab draws, as OpenTofu logged it. */
export const FAILED_APPLY_LOG = `aws_s3_bucket.logs: Creating...
aws_s3_bucket.logs: Creation complete after 2s [id=acme-logs]
aws_iam_role.node: Creating...
aws_iam_role.node: Creation complete after 1s [id=acme-node]
aws_instance.web: Creating...
╷
│ Error: creating EC2 Instance: UnauthorizedOperation: You are not authorized to perform this operation.
│
│   with aws_instance.web,
│   on main.tf line 12, in resource "aws_instance" "web":
│   12: resource "aws_instance" "web" {
│
╵
`;

/** Each planned resource and where the apply left it. */
export const RESOURCES: { address: string; state: 'done' | 'failed' | 'skipped' }[] = [
  { address: 'aws_s3_bucket.logs', state: 'done' },
  { address: 'aws_iam_role.node', state: 'done' },
  { address: 'aws_instance.web', state: 'failed' },
  { address: 'aws_eip.web', state: 'skipped' },
];


const change = (address: string, actions: string[]) => {
  const [type, name] = address.split('.');
  return { address, type, name, change: { actions } };
};

/** The plan both the successful and the failed apply ran, as the run's plan JSON holds it. */
export const APPLY_PLAN_OUTPUT: Record<string, unknown> = {
  resource_changes: RESOURCES.map(r => change(r.address, ['create'])),
};

/** The same plan applied without an error. */
export const SUCCESSFUL_APPLY_LOG = `aws_s3_bucket.logs: Creating...
aws_s3_bucket.logs: Creation complete after 2s [id=acme-logs]
aws_iam_role.node: Creating...
aws_iam_role.node: Creation complete after 1s [id=acme-node]
aws_instance.web: Creating...
aws_instance.web: Creation complete after 31s [id=i-0a1b2c3d4e5f]
aws_eip.web: Creating...
aws_eip.web: Creation complete after 2s [id=eipalloc-0f1e2d3c]

Apply complete! Resources: 4 added, 0 changed, 0 destroyed.
`;

/** A destroy of the same four resources, for the lab to stream line by line. */
export const DESTROY_PLAN_OUTPUT: Record<string, unknown> = {
  resource_changes: RESOURCES.map(r => change(r.address, ['delete'])),
};

export const DESTROY_LOG_LINES = [
  'aws_eip.web: Destroying... [id=eipalloc-0f1e2d3c]',
  'aws_eip.web: Destruction complete after 1s',
  'aws_instance.web: Destroying... [id=i-0a1b2c3d4e5f]',
  'aws_instance.web: Destruction complete after 40s',
  'aws_iam_role.node: Destroying... [id=acme-node]',
  'aws_iam_role.node: Destruction complete after 1s',
  'aws_s3_bucket.logs: Destroying... [id=acme-logs]',
  'aws_s3_bucket.logs: Destruction complete after 1s',
];

// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

// What the credential form makes of the stored key of an AWS credential, its state and what a save sends, and
// of the cloud of an Azure one.

import type { UpdateCredentialInput } from '@/api/ansible';
import type { FieldRefusal } from './credentialConnection';

/** The capability of the credentials list's meta that says the API stores a session token. */
export const AWS_SESSION_TOKEN = 'aws-session-token';

/** The capability of the credentials list's meta that says the API stores the cloud of an Azure credential. */
export const AZURE_CLOUD = 'azure-cloud-environment';

/** Azure's clouds, by the names the API and azure.azcollection know them. */
export const AZURE_CLOUDS = [
  { value: 'AzureCloud', label: 'Azure public cloud' },
  { value: 'AzureUSGovernment', label: 'Azure US Government' },
  { value: 'AzureChinaCloud', label: 'Azure China (21Vianet)' },
] as const;

/** The key an edit puts in place of the stored one; undefined while the stored one is kept. */
export type AWSKeyForm = { accessKeyId: string; secretAccessKey: string; sessionToken: string } | undefined;

export const NO_AWS_KEY: NonNullable<AWSKeyForm> = { accessKeyId: '', secretAccessKey: '', sessionToken: '' };

/** Why the key cannot be sent, at the field to correct; undefined when it can. */
export function awsKeyRefusal(form: AWSKeyForm): FieldRefusal | undefined {
  if (form?.accessKeyId.trim() === '') {
    return { attribute: 'aws-access-key-id', message: 'Enter the new access key ID, or keep the current key.' };
  }
  if (form?.secretAccessKey.trim() === '') {
    return { attribute: 'aws-secret-access-key', message: 'Enter the new secret access key, or keep the current key.' };
  }
  return undefined;
}

/**
 * The key an edit sends. A new key always goes with its session token, empty when it has none: the credential
 * may hold the token of the old key, also one stored since the form was opened, and AWS would refuse the two.
 */
export function changedAWSKey(
  form: AWSKeyForm,
): Pick<UpdateCredentialInput, 'aws_access_key_id' | 'aws_secret_access_key' | 'aws_session_token'> {
  if (!form) return {};
  return {
    aws_access_key_id: form.accessKeyId.trim(),
    aws_secret_access_key: form.secretAccessKey.trim(),
    aws_session_token: form.sessionToken.trim(),
  };
}

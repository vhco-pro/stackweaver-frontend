// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { ReadError } from '@/components/layout/ReadError';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Smartphone, Monitor, Trash2, Eye, EyeOff, Loader2, CheckCircle2, X, Key, Mail, MessageSquare, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input, InputAction } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ui/surface';
import { dangerOutline } from '@/lib/surfaces';
import { twoFactorApi, settingsApi } from '@/api/client';
import QRCode from 'qrcode';
import { useAuth } from '@/contexts/AuthContext';

export default function SecuritySettings() {
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordData, setPasswordData] = useState({
    current: '',
    new: '',
    confirm: '',
  });

  // 2FA state
  const [settingUp2FA, setSettingUp2FA] = useState(false);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUrl, setTotpUrl] = useState<string | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const statusKey = ['two-factor-status', session?.user.id];
  const status = useQuery({ queryKey: statusKey, queryFn: twoFactorApi.getStatus });
  const devices = useQuery({ queryKey: ['mfa-devices', session?.user.id], queryFn: twoFactorApi.listDevices });
  const sessionsQuery = useQuery({ queryKey: ['security-sessions', session?.user.id], queryFn: settingsApi.listSessions });
  const twoFAEnabled = status.data?.enabled;
  const [revoking, setRevoking] = useState<string | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  // What is waiting on a confirmation dialog. Nothing is disabled or revoked until confirmed.
  const [confirmingDisable2FA, setConfirmingDisable2FA] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<string | null>(null);

  const handlePasswordChange = (field: string, value: string) => {
    setPasswordData(prev => ({ ...prev, [field]: value }));
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (passwordData.new !== passwordData.confirm) {
      setPasswordError('New passwords do not match');
      return;
    }

    if (passwordData.new.length < 8) {
      setPasswordError('New password must be at least 8 characters long');
      return;
    }

    try {
      setChangingPassword(true);
      setPasswordError(null);
      setPasswordSuccess(null);
      await settingsApi.changePassword(passwordData.current, passwordData.new);
      setPasswordSuccess('Password changed successfully!');
      setPasswordData({ current: '', new: '', confirm: '' });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setChangingPassword(false);
    }
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Active now';
    if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
    return date.toLocaleDateString();
  };

  const start2FASetup = async () => {
    try {
      setSettingUp2FA(true);
      setError(null);
      setSuccess(null);
      const response = await twoFactorApi.start();
      setTotpSecret(response.secret);
      setTotpUrl(response.url);
      
      // Generate QR code
      if (response.url) {
        try {
          const dataUrl = await QRCode.toDataURL(response.url, {
            width: 200,
            margin: 2,
          });
          setQrCodeDataUrl(dataUrl);
        } catch (qrError) {
          console.error('Failed to generate QR code:', qrError);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start 2FA setup');
      setSettingUp2FA(false);
    }
  };

  const verify2FA = async () => {
    if (!verificationCode || verificationCode.length !== 6) {
      setError('Please enter a valid 6-digit code');
      return;
    }

    try {
      setVerifying(true);
      setError(null);
      await twoFactorApi.verify(verificationCode);
      setSuccess('2FA enabled successfully!');
      await queryClient.cancelQueries({ queryKey: statusKey });
      queryClient.setQueryData(statusKey, { enabled: true });
      setSettingUp2FA(false);
      setTotpSecret(null);
      setTotpUrl(null);
      setQrCodeDataUrl(null);
      setVerificationCode('');
      // Reload MFA devices to show the newly enabled TOTP
      void devices.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setVerifying(false);
    }
  };

  const remove2FA = async () => {
    try {
      setError(null);
      await twoFactorApi.remove();
      setSuccess('2FA disabled successfully');
      await queryClient.cancelQueries({ queryKey: statusKey });
      queryClient.setQueryData(statusKey, { enabled: false });
      // Reload MFA devices to reflect the change
      void devices.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable 2FA');
    }
  };

  const cancel2FASetup = () => {
    setSettingUp2FA(false);
    setTotpSecret(null);
    setTotpUrl(null);
    setQrCodeDataUrl(null);
    setVerificationCode('');
    setError(null);
    setSuccess(null);
  };

  const revokeSession = async (sessionId: string) => {
    try {
      setRevoking(sessionId);
      setSessionsError(null);
      await settingsApi.revokeSession(sessionId);
      // Reload sessions to update the list
      await sessionsQuery.refetch();
      // If we revoked the current session, we'll be logged out automatically
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : 'Failed to revoke session');
      console.error('Failed to revoke session:', err);
    } finally {
      setRevoking(null);
    }
  };

  const confirmDisable2FA = async () => {
    setConfirmingDisable2FA(false);
    await remove2FA();
  };

  const confirmRevoke = async () => {
    const sessionId = pendingRevoke;
    setPendingRevoke(null);
    if (!sessionId) return;
    await revokeSession(sessionId);
  };

  return (
    <Page ramp="account" className="space-y-8">
      <PageHeader
        icon={Shield}
        title="Security Settings"
        subtitle="Manage authentication, API keys, and security settings"
        backTo={{ to: '/settings', label: 'Back to Settings' }}
      />

      <div className="space-y-6">
        {/* Change Password */}
        <Surface variant="panel" glow="purple" className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Lock className="h-5 w-5 text-blue-500" />
            Change Password
          </h3>
          
          {/* Success/Error Messages for Password */}
          {passwordSuccess && (
            <div className="mb-4 p-3 rounded-lg bg-green-500/10 border border-green-500/20 flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-4 w-4" />
              {passwordSuccess}
            </div>
          )}
          {passwordError && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <X className="h-4 w-4" />
              {passwordError}
            </div>
          )}
          
          <form onSubmit={(e) => { void handlePasswordSubmit(e); }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">Current Password</Label>
              <Input
                id="current-password"
                type={showCurrentPassword ? 'text' : 'password'}
                value={passwordData.current}
                onChange={(e) => handlePasswordChange('current', e.target.value)}
                placeholder="Enter current password"
                trailing={
                  <InputAction
                    onClick={() => { setShowCurrentPassword(!showCurrentPassword); }}
                    aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrentPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type={showNewPassword ? 'text' : 'password'}
                value={passwordData.new}
                onChange={(e) => handlePasswordChange('new', e.target.value)}
                placeholder="Enter new password"
                trailing={
                  <InputAction
                    onClick={() => { setShowNewPassword(!showNewPassword); }}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  >
                    {showNewPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm New Password</Label>
              <Input
                id="confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                value={passwordData.confirm}
                onChange={(e) => handlePasswordChange('confirm', e.target.value)}
                placeholder="Confirm new password"
                trailing={
                  <InputAction
                    onClick={() => { setShowConfirmPassword(!showConfirmPassword); }}
                    aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                  >
                    {showConfirmPassword ? <EyeOff /> : <Eye />}
                  </InputAction>
                }
              />
            </div>
            
            <div className="flex justify-end">
              <GradientButton
                ramp="app"
                type="submit"
                disabled={changingPassword}
                className="w-auto px-4 py-2"
              >
                {changingPassword ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Changing...
                  </>
                ) : (
                  'Update Password'
                )}
              </GradientButton>
            </div>
          </form>
        </Surface>

        {/* Two-Factor Authentication */}
        <Surface variant="panel" glow="purple" className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold mb-1 flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-blue-500" />
                Two-Factor Authentication
              </h3>
              <p className="text-sm text-muted-foreground">
                Add an extra layer of security to your account
              </p>
            </div>
            {twoFAEnabled !== undefined && (
              <Switch classicLook="blue-cyan"
                checked={twoFAEnabled}
                disabled={status.isError}
                onCheckedChange={() => {
                  if (twoFAEnabled) {
                    setConfirmingDisable2FA(true);
                  } else {
                    void start2FASetup();
                  }
                }}
                aria-label="Two-Factor Authentication"
              />
            )}
            {status.isLoading && (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            )}
          </div>

          {status.isError && (
            <ReadError message="Could not load two-factor status" retry={() => { void status.refetch(); }} fetching={status.isFetching} />
          )}
          {/* Success/Error Messages */}
          {success && (
            <div className="mb-4 p-3 rounded-lg bg-green-500/10 border border-green-500/20 flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-4 w-4" />
              {success}
            </div>
          )}
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <X className="h-4 w-4" />
              {error}
            </div>
          )}

          {/* 2FA Setup Flow */}
          {settingUp2FA && totpUrl && (
            <div className="space-y-4 mt-4">
              <div className="p-4 rounded-xl bg-white/5 dark:bg-black/5 border border-white/10">
                <p className="text-sm text-muted-foreground mb-4">
                  Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)
                </p>
                <div className="flex justify-center mb-4">
                  <div className="p-4 bg-white rounded-lg">
                    {qrCodeDataUrl ? (
                      <img src={qrCodeDataUrl} alt="TOTP QR Code" className="w-[200px] h-[200px]" />
                    ) : (
                      <div className="w-[200px] h-[200px] flex items-center justify-center">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-center">
                  <p className="text-xs text-muted-foreground mb-2">Or enter this code manually:</p>
                  <code className="px-3 py-2 rounded-lg bg-white/5 dark:bg-black/10 border border-white/10 dark:border-white/5 text-sm font-mono break-all">
                    {totpSecret}
                  </code>
                </div>
              </div>

              <Field label="Enter verification code" hint="Enter the 6-digit code from your authenticator app" hintSize="sm">
                <Input
                  id="totp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setVerificationCode(value);
                    setError(null);
                  }}
                  placeholder="000000"
                  mono
                />
              </Field>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={cancel2FASetup}
                  disabled={verifying}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <GradientButton
                  ramp="app"
                  emphasis="secondary"
                  onClick={() => { void verify2FA(); }}
                  disabled={verifying || verificationCode.length !== 6}
                  className="w-auto flex-1 px-4 py-2"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    'Verify & Enable'
                  )}
                </GradientButton>
              </div>
            </div>
          )}

          {/* 2FA Actions */}
          {!settingUp2FA && twoFAEnabled !== undefined && !status.isError && (
            <div className="flex gap-3">
              {twoFAEnabled ? (
                <Button
                  variant="outline"
                  onClick={() => { setConfirmingDisable2FA(true); }}
                  className={dangerOutline}
                >
                  Disable 2FA
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => { void start2FASetup(); }}
                >
                  {settingUp2FA ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Setting up...
                    </>
                  ) : (
                    'Set Up 2FA'
                  )}
                </Button>
              )}
            </div>
          )}
        </Surface>

        {/* Active MFA Devices */}
        <Surface variant="panel" glow="purple" className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Shield className="h-5 w-5 text-blue-500" />
            Active MFA Devices
          </h3>
          
          {devices.isError && (
            <ReadError message="Could not load MFA devices" retry={() => { void devices.refetch(); }} fetching={devices.isFetching} />
          )}
          {devices.isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : devices.data?.length === 0 && !devices.isError ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground">No MFA devices configured</p>
              <p className="text-sm text-muted-foreground mt-2">
                Enable 2FA above to add your first MFA device
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {devices.data?.map((device, index) => {
                const getDeviceIcon = () => {
                  switch (device.type) {
                    case 'TOTP':
                      return <Smartphone className="h-5 w-5" />;
                    case 'PASSKEY':
                      return <Key className="h-5 w-5" />;
                    case 'U2F':
                      return <Shield className="h-5 w-5" />;
                    case 'OTP_SMS':
                      return <MessageSquare className="h-5 w-5" />;
                    case 'OTP_EMAIL':
                      return <Mail className="h-5 w-5" />;
                    default:
                      return <Shield className="h-5 w-5" />;
                  }
                };

                const getDeviceColor = () => {
                  switch (device.type) {
                    case 'TOTP':
                      return 'from-blue-500 to-cyan-500';
                    case 'PASSKEY':
                      return 'from-cyan-500 to-blue-500';
                    case 'U2F':
                      return 'from-indigo-500 to-blue-500';
                    case 'OTP_SMS':
                      return 'from-purple-500 to-indigo-500';
                    case 'OTP_EMAIL':
                      return 'from-violet-500 to-purple-500';
                    default:
                      return 'from-gray-500 to-gray-600';
                  }
                };

                const isActive = device.state === 'AUTH_FACTOR_STATE_ACTIVE' || device.state === 'AUTH_FACTOR_STATE_READY';

                return (
                  <div
                    key={device.id || `${device.type}-${index}`}
                    className="flex items-center justify-between p-4 rounded-xl border border-white/10 dark:border-white/5 bg-white/5 dark:bg-black/5"
                  >
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        'flex h-10 w-10 items-center justify-center rounded-xl',
                        `bg-gradient-to-br ${getDeviceColor()}`,
                        'text-white'
                      )}>
                        {getDeviceIcon()}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{device.name}</span>
                          {isActive && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-600 dark:text-green-400">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {device.type.replace('_', ' ')}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        {/* Active Sessions */}
        <Surface variant="panel" glow="purple" className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Monitor className="h-5 w-5 text-blue-500" />
            Active Sessions
          </h3>

          {sessionsError && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <X className="h-4 w-4" />
              {sessionsError}
            </div>
          )}
          
          {sessionsQuery.isError && (
            <ReadError message="Could not load sessions" retry={() => { void sessionsQuery.refetch(); }} fetching={sessionsQuery.isFetching} />
          )}
          {sessionsQuery.isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : sessionsQuery.data?.length === 0 && !sessionsQuery.isError ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground">No active sessions found</p>
            </div>
          ) : (
            <div className="space-y-3">
              {sessionsQuery.data?.map((session) => {
                const isCurrent = session.is_current || false;
                return (
                  <div
                    key={session.id}
                    className="flex items-center justify-between p-4 rounded-xl border border-white/10 dark:border-white/5 bg-white/5 dark:bg-black/5"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-medium">{session.user_agent}</span>
                        {isCurrent && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-600 dark:text-green-400">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        Created: {formatDate(session.creation_date)}
                        {session.expiration_date && ` • Expires: ${formatDate(session.expiration_date)}`}
                      </div>
                      {session.factors && session.factors.length > 0 && (
                        <div className="text-xs text-muted-foreground mt-1">
                          Factors: {session.factors.join(', ')}
                        </div>
                      )}
                    </div>
                    {!isCurrent && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => { setPendingRevoke(session.id); }}
                        disabled={revoking === session.id}
                        className={dangerOutline}
                      >
                        {revoking === session.id ? (
                          <>
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            Revoking...
                          </>
                        ) : (
                          <>
                            <Trash2 className="h-4 w-4 mr-2" />
                            Revoke
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      </div>

      <ConfirmDialog
        open={confirmingDisable2FA}
        onOpenChange={setConfirmingDisable2FA}
        title="Disable 2FA?"
        description="Are you sure you want to disable 2FA? This will reduce your account security."
        confirmLabel="Disable 2FA"
        variant="destructive"
        onConfirm={confirmDisable2FA}
      />

      <ConfirmDialog
        open={pendingRevoke !== null}
        onOpenChange={(open) => { if (!open) setPendingRevoke(null); }}
        title="Revoke session?"
        description="Are you sure you want to revoke this session? You will be logged out from that device."
        confirmLabel="Revoke"
        variant="destructive"
        onConfirm={confirmRevoke}
      />
    </Page>
  );
}


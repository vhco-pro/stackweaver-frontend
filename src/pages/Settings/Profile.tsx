// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { useMountEffect } from '@/hooks/useMountEffect';
import { User, Save, Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { Surface } from '@/components/ui/surface';
import { ReadError } from '@/components/layout/ReadError';
import { accountApi, type UserProfile } from '@/api/client';
import { changedFields } from '@/lib/changedFields';
import { formatDate, readDateFormat } from '@/lib/timeFormat';

function profileFields({ name, email, username, bio, company, location }: UserProfile) {
  return { name, email, username, bio, company, location };
}

function shownDate(timestamp: string) {
  return timestamp ? formatDate(timestamp.slice(0, 10), readDateFormat()) : 'Unknown';
}

export default function ProfileSettings() {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    username: '',
    bio: '',
    company: '',
    location: '',
  });
  const [storedProfile, setStoredProfile] = useState<UserProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const loadProfile = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      setError(null);
      const profile = await accountApi.details();
      setStoredProfile(profile);
      setFormData(profileFields(profile));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the profile');
    } finally {
      setLoading(false);
    }
  };

  useMountEffect(() => {
    void loadProfile();
  });

  const handleChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    setSuccess(false);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storedProfile || loadError) return;
    const updatePayload = changedFields(profileFields(storedProfile), formData);
    if (Object.keys(updatePayload).length === 0) return;
    try {
      setSaving(true);
      setError(null);
      setSuccess(false);
      
      const updated = await accountApi.update(updatePayload);
      setPendingEmail(updated.unconfirmed_email ?? null);
      setSuccess(true);
      // Reload profile to get updated data
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page ramp="account" className="space-y-8">
      <PageHeader
        icon={User}
        title="Profile Settings"
        subtitle="Manage your personal information and preferences"
        backTo={{ to: '/settings', label: 'Back to Settings' }}
      />

      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 p-4 text-red-400">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg bg-green-500/10 border border-green-500/20 p-4 text-green-400">
          {pendingEmail
            ? `Profile updated. Confirm ${pendingEmail} from the message the identity provider sent; your account keeps its current address until then.`
            : 'Profile updated successfully!'}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="text-muted-foreground">Loading profile...</div>
        </div>
      ) : loadError ? (
        <ReadError message={loadError} retry={() => { void loadProfile(); }} />
      ) : storedProfile && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Form */}
        <div className="lg:col-span-2 space-y-6">
          <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-6">
            {/* Profile Picture */}
            <Surface variant="panel" glow="blue" className="p-6">
              <div className="flex items-center gap-6">
                <div className="relative">
                  <div className="h-24 w-24 rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center text-white text-2xl font-bold">
                    {formData.name ? formData.name.charAt(0).toUpperCase() : '?'}
                  </div>
                  <button
                    type="button"
                    aria-label="Change profile picture"
                    className="absolute bottom-0 right-0 h-8 w-8 rounded-full max-sm:after:absolute max-sm:after:-inset-1.5 max-sm:after:content-[''] bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center text-white shadow-lg transition-[opacity,transform] hover:opacity-90 active:opacity-80 motion-safe:active:scale-[0.97]"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                </div>
                <div>
                  <h3 className="font-semibold mb-1">Profile Picture</h3>
                  <p className="text-sm text-muted-foreground mb-3">
                    Upload a new profile picture. JPG, PNG or GIF. Max size 2MB.
                  </p>
                  <Button type="button" variant="outline" size="sm">
                    Change Photo
                  </Button>
                </div>
              </div>
            </Surface>

            {/* Basic Information */}
            <Surface variant="panel" glow="blue" className="p-6 space-y-4">
              <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <User className="h-5 w-5 text-blue-500" />
                Basic Information
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Full Name">
                  <Input
                    id="name"
                    value={formData.name}
                    onChange={(e) => handleChange('name', e.target.value)}
                    placeholder="John Doe"
                  />
                </Field>
                <Field label="Username">
                  <Input
                    id="username"
                    value={formData.username}
                    onChange={(e) => handleChange('username', e.target.value)}
                    placeholder="johndoe"
                  />
                </Field>
                <Field label="Email Address" className="md:col-span-2">
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => handleChange('email', e.target.value)}
                    placeholder="john.doe@example.com"
                  />
                </Field>
                <Field label="Company">
                  <Input
                    id="company"
                    value={formData.company}
                    onChange={(e) => handleChange('company', e.target.value)}
                    placeholder="Acme Corp"
                  />
                </Field>
                <Field label="Location">
                  <Input
                    id="location"
                    value={formData.location}
                    onChange={(e) => handleChange('location', e.target.value)}
                    placeholder="San Francisco, CA"
                  />
                </Field>
                <Field label="Bio" className="md:col-span-2">
                  <Textarea
                    id="bio"
                    value={formData.bio}
                    onChange={(e) => handleChange('bio', e.target.value)}
                    placeholder="Tell us about yourself..."
                    className="min-h-[100px]"
                  />
                </Field>
              </div>
            </Surface>

            {/* Actions */}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => { void loadProfile(); }} disabled={saving}>
                Cancel
              </Button>
              <GradientButton ramp="app" type="submit" disabled={saving} className="w-auto px-4 py-2">
                <Save className="h-4 w-4 mr-2" />
                {saving ? 'Saving...' : 'Save Changes'}
              </GradientButton>
            </div>
          </form>
        </div>

        {/* Sidebar Info */}
        <div className="space-y-6">
          <Surface variant="panel" glow="blue" className="p-6">
            <h3 className="font-semibold mb-3">Account Information</h3>
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-muted-foreground">Member since</p>
                <p className="font-medium">{shownDate(storedProfile.created_at)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Last updated</p>
                <p className="font-medium">{shownDate(storedProfile.updated_at)}</p>
              </div>
            </div>
          </Surface>
        </div>
        </div>
      )}
    </Page>
  );
}


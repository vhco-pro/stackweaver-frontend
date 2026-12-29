// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Bell, Mail, Smartphone, MessageSquare } from 'lucide-react';
import { GradientButton } from '@/components/ui/gradient-button';
import { Switch } from '@/components/ui/switch';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Surface } from '@/components/ui/surface';

interface NotificationSetting {
  id: string;
  label: string;
  description: string;
  email: boolean;
  push: boolean;
  inApp: boolean;
}

export default function NotificationSettings() {
  const [settings, setSettings] = useState<NotificationSetting[]>([
    {
      id: 'runs',
      label: 'Run Status Updates',
      description: 'Get notified when runs start, complete, or fail',
      email: true,
      push: true,
      inApp: true,
    },
    {
      id: 'workspace',
      label: 'Workspace Changes',
      description: 'Notifications for workspace updates and changes',
      email: true,
      push: false,
      inApp: true,
    },
    {
      id: 'team',
      label: 'Team Activity',
      description: 'Updates when team members make changes',
      email: false,
      push: false,
      inApp: true,
    },
    {
      id: 'security',
      label: 'Security Alerts',
      description: 'Important security notifications and alerts',
      email: true,
      push: true,
      inApp: true,
    },
    {
      id: 'projects',
      label: 'Project Updates',
      description: 'Notifications about project changes',
      email: false,
      push: false,
      inApp: true,
    },
  ]);

  const toggleSetting = (id: string, type: 'email' | 'push' | 'inApp') => {
    setSettings(prev =>
      prev.map(setting =>
        setting.id === id
          ? { ...setting, [type]: !setting[type] }
          : setting
      )
    );
  };

  return (
    <Page ramp="notifications" className="space-y-8">
      <PageHeader
        icon={Bell}
        title="Notification Settings"
        subtitle="Configure email and in-app notification preferences"
        backTo={{ to: '/settings', label: 'Back to Settings' }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Settings */}
        <div className="lg:col-span-2 space-y-6">
          {/* Notification Channels */}
          <Surface variant="panel" glow="purple" className="p-6">
            <h3 className="text-lg font-semibold mb-6 flex items-center gap-2">
              <Bell className="h-5 w-5 text-indigo-500" />
              Notification Channels
            </h3>
            
            <div className="space-y-4">
              {settings.map((setting) => (
                <div
                  key={setting.id}
                  className="p-4 rounded-xl border border-white/10 dark:border-white/5 bg-white/5 dark:bg-black/5"
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex-1">
                      <h4 className="font-medium mb-1">{setting.label}</h4>
                      <p className="text-sm text-muted-foreground">{setting.description}</p>
                    </div>
                  </div>
                  
                  <div className="mt-4 flex items-center gap-6 max-sm:flex-wrap">
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm">Email</span>
                      <Switch classicLook="indigo-blue"
                        checked={setting.email}
                        onCheckedChange={() => { toggleSetting(setting.id, 'email'); }}
                        aria-label={`${setting.label}: Email`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Smartphone className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm">Push</span>
                      <Switch classicLook="indigo-blue"
                        checked={setting.push}
                        onCheckedChange={() => { toggleSetting(setting.id, 'push'); }}
                        aria-label={`${setting.label}: Push`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <MessageSquare className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm">In-App</span>
                      <Switch classicLook="indigo-blue"
                        checked={setting.inApp}
                        onCheckedChange={() => { toggleSetting(setting.id, 'inApp'); }}
                        aria-label={`${setting.label}: In-App`}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Surface>

          {/* Actions */}
          <div className="flex justify-end">
            <GradientButton ramp="app" className="w-auto px-4 py-2">
              Save Preferences
            </GradientButton>
          </div>
        </div>

        {/* Sidebar Info */}
        <div className="space-y-6">
          <Surface variant="panel" glow="purple" className="p-6">
            <h3 className="font-semibold mb-3">Notification Preferences</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Choose how you want to receive notifications. You can enable or disable each channel for different types of events.
            </p>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span>Email notifications are sent to your registered email address</span>
              </div>
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-muted-foreground" />
                <span>Push notifications require browser permission</span>
              </div>
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-muted-foreground" />
                <span>In-app notifications appear in the application</span>
              </div>
            </div>
          </Surface>
        </div>
      </div>
    </Page>
  );
}


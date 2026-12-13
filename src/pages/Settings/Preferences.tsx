// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { useState } from 'react';
import { Globe, Palette, Languages, Clock, Layout } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useRunDisplayPreferences } from '@/contexts/RunDisplayPreferencesContext';
import { useControlStyleSetting } from '@/contexts/ControlStyleContext';
import type { ControlStyle } from '@/lib/controlStyles';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** A preference picked from a list, on the shared Select so it follows the control style. */
const PreferenceSelect = ({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value}>
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const ToggleSwitch = ({ enabled, onChange, label }: { enabled: boolean; onChange: () => void; label: string }) => (
  <button
    type="button"
    role="switch"
    aria-checked={enabled}
    aria-label={label}
    onClick={onChange}
    className={cn(
      'relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
      enabled ? 'bg-gradient-to-r from-indigo-500 to-violet-500' : 'bg-gray-300 dark:bg-gray-600'
    )}
  >
    <span
      className={cn(
        'inline-block h-4 w-4 transform rounded-full bg-white transition-transform',
        enabled ? 'translate-x-6' : 'translate-x-1'
      )}
    />
  </button>
);

const CONTROL_STYLE_OPTIONS: { value: ControlStyle; label: string; description: string }[] = [
  { value: 'modern', label: 'Modern (default)', description: 'Hairline controls with a soft fill' },
  { value: 'classic', label: 'Classic', description: 'The earlier bordered look' },
];

const PREFS_STORAGE_KEY = 'general-preferences';

interface GeneralPreferences {
  theme: string;
  language: string;
  timezone: string;
  dateFormat: string;
  timeFormat: string;
  compactMode: boolean;
}

const defaultPreferences: GeneralPreferences = {
  theme: 'system',
  language: 'en',
  timezone: 'UTC',
  dateFormat: 'YYYY-MM-DD',
  timeFormat: '24h',
  compactMode: false,
};

function loadPreferences(): GeneralPreferences {
  try {
    const stored = localStorage.getItem(PREFS_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<GeneralPreferences>;
      return { ...defaultPreferences, ...parsed };
    }
  } catch {
    // ignore
  }
  return defaultPreferences;
}

export default function PreferencesSettings() {
  const { preferences: runDisplayPrefs, updatePreference: updateRunDisplayPref } = useRunDisplayPreferences();
  const { style: controlStyle, setStyle: setControlStyle } = useControlStyleSetting();
  const [preferences, setPreferencesRaw] = useState<GeneralPreferences>(loadPreferences);

  const setPreferences: typeof setPreferencesRaw = (action) => {
    setPreferencesRaw((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      try {
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <Page ramp="preferences" className="space-y-8">
      <PageHeader
        icon={Globe}
        title="Preferences"
        subtitle="Customize your workspace and display preferences"
        backTo={{ to: '/settings', label: 'Back to Settings' }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Settings */}
        <div className="lg:col-span-2 space-y-6">
          {/* Appearance */}
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Palette className="h-5 w-5 text-indigo-500" />
              Appearance
            </h3>
            
            <div className="space-y-4">
              <div>
                <Label className="mb-2 block">Theme</Label>
                <div className="grid grid-cols-3 gap-3">
                  {['light', 'dark', 'system'].map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => setPreferences(prev => ({ ...prev, theme }))}
                      className={cn(
                        'p-3 rounded-xl border-2 transition-all',
                        preferences.theme === theme
                          ? 'border-indigo-500 bg-indigo-500/10'
                          : 'border-slate-300 hover:border-slate-400 dark:border-white/10 dark:hover:border-white/20'
                      )}
                    >
                      <div className="text-sm font-medium capitalize">{theme}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label id="control-style-label" className="mb-1 block">Control style</Label>
                <p id="control-style-hint" className="mb-2 text-sm text-muted-foreground">
                  How buttons, search fields and menus look across the app.
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="control-style-label"
                  aria-describedby="control-style-hint"
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {CONTROL_STYLE_OPTIONS.map((option) => {
                    const selected = controlStyle === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => { setControlStyle(option.value); }}
                        className={cn(
                          'min-h-11 rounded-xl border-2 p-3 text-left transition-all duration-150',
                          selected
                            ? 'border-indigo-500 bg-indigo-500/10'
                            : 'border-slate-300 hover:border-slate-400 dark:border-white/10 dark:hover:border-white/20'
                        )}
                      >
                        <div className="text-sm font-medium">{option.label}</div>
                        <div className="text-xs text-muted-foreground">{option.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Language & Region */}
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Languages className="h-5 w-5 text-indigo-500" />
              Language & Region
            </h3>
            
            <div className="space-y-4">
              <div>
                <Label htmlFor="language" className="mb-2 block">Language</Label>
                <PreferenceSelect
                  id="language"
                  value={preferences.language}
                  onChange={(value) => setPreferences(prev => ({ ...prev, language: value }))}
                  options={[{ value: 'en', label: 'English' }, { value: 'es', label: 'Spanish' }, { value: 'fr', label: 'French' }, { value: 'de', label: 'German' }, { value: 'nl', label: 'Dutch' }]}
                />
              </div>
              
              <div>
                <Label htmlFor="timezone" className="mb-2 block">Timezone</Label>
                <PreferenceSelect
                  id="timezone"
                  value={preferences.timezone}
                  onChange={(value) => setPreferences(prev => ({ ...prev, timezone: value }))}
                  options={[{ value: 'UTC', label: 'UTC' }, { value: 'America/New_York', label: 'Eastern Time (ET)' }, { value: 'America/Chicago', label: 'Central Time (CT)' }, { value: 'America/Denver', label: 'Mountain Time (MT)' }, { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' }, { value: 'Europe/London', label: 'London (GMT)' }, { value: 'Europe/Paris', label: 'Paris (CET)' }, { value: 'Asia/Tokyo', label: 'Tokyo (JST)' }]}
                />
              </div>
            </div>
          </div>

          {/* Date & Time */}
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Clock className="h-5 w-5 text-indigo-500" />
              Date & Time
            </h3>
            
            <div className="space-y-4">
              <div>
                <Label htmlFor="date-format" className="mb-2 block">Date Format</Label>
                <PreferenceSelect
                  id="date-format"
                  value={preferences.dateFormat}
                  onChange={(value) => setPreferences(prev => ({ ...prev, dateFormat: value }))}
                  options={[{ value: 'YYYY-MM-DD', label: '2024-01-15' }, { value: 'MM/DD/YYYY', label: '01/15/2024' }, { value: 'DD/MM/YYYY', label: '15/01/2024' }, { value: 'DD MMM YYYY', label: '15 Jan 2024' }]}
                />
              </div>
              
              <div>
                <Label htmlFor="time-format" className="mb-2 block">Time Format</Label>
                <div className="grid grid-cols-2 gap-3">
                  {['12h', '24h'].map((format) => (
                    <button
                      key={format}
                      type="button"
                      onClick={() => setPreferences(prev => ({ ...prev, timeFormat: format }))}
                      className={cn(
                        'p-3 rounded-xl border-2 transition-all',
                        preferences.timeFormat === format
                          ? 'border-indigo-500 bg-indigo-500/10'
                          : 'border-slate-300 hover:border-slate-400 dark:border-white/10 dark:hover:border-white/20'
                      )}
                    >
                      <div className="text-sm font-medium">{format}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Display Options */}
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Layout className="h-5 w-5 text-indigo-500" />
              Display Options
            </h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Compact Mode</div>
                  <div className="text-sm text-muted-foreground">
                    Reduce spacing and padding for a more compact view
                  </div>
                </div>
                <ToggleSwitch
                  enabled={preferences.compactMode}
                  onChange={() => setPreferences(prev => ({ ...prev, compactMode: !prev.compactMode }))}
                  label="Compact Mode"
                />
              </div>
            </div>
          </div>

          {/* Run Display Options */}
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Layout className="h-5 w-5 text-indigo-500" />
              Run Display Options
            </h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Action Text</div>
                  <div className="text-sm text-muted-foreground">
                    Display text labels next to action icons (Create, Update, Delete, Replace)
                  </div>
                </div>
                <ToggleSwitch
                  enabled={runDisplayPrefs.showActionText}
                  onChange={() => updateRunDisplayPref('showActionText', !runDisplayPrefs.showActionText)}
                  label="Show Action Text"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Total Changes Badge</div>
                  <div className="text-sm text-muted-foreground">
                    Display the total changes summary badge in run details
                  </div>
                </div>
                <ToggleSwitch
                  enabled={runDisplayPrefs.showTotalChangesBadge}
                  onChange={() => updateRunDisplayPref('showTotalChangesBadge', !runDisplayPrefs.showTotalChangesBadge)}
                  label="Show Total Changes Badge"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Terminal During Planning</div>
                  <div className="text-sm text-muted-foreground">
                    Display live terminal output during plan phase (default: spinner view)
                  </div>
                </div>
                <ToggleSwitch
                  enabled={runDisplayPrefs.showTerminalDuringPlanning}
                  onChange={() => updateRunDisplayPref('showTerminalDuringPlanning', !runDisplayPrefs.showTerminalDuringPlanning)}
                  label="Show Terminal During Planning"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">JSON String Color</div>
                  <div className="text-sm text-muted-foreground">
                    Color for JSON strings in syntax highlighting (white for better visibility/accessibility)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => updateRunDisplayPref('jsonStringColor', 'green')}
                    className={cn(
                      "px-3 py-1.5 text-sm rounded-md transition-colors",
                      runDisplayPrefs.jsonStringColor === 'green'
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80 text-muted-foreground"
                    )}
                  >
                    Green
                  </button>
                  <button
                    onClick={() => updateRunDisplayPref('jsonStringColor', 'white')}
                    className={cn(
                      "px-3 py-1.5 text-sm rounded-md transition-colors",
                      runDisplayPrefs.jsonStringColor === 'white'
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80 text-muted-foreground"
                    )}
                  >
                    White
                  </button>
                </div>
              </div>
            </div>
          </div>

        </div>

        {/* Sidebar Info */}
        <div className="space-y-6">
          <div className={cn(
            'rounded-2xl',
            'bg-gradient-to-br from-white/90 via-white/75 to-white/60 dark:from-black/10 dark:via-black/5 dark:to-transparent',
            'backdrop-blur-md border border-gray-300/80 dark:border-white/10',
            'p-6 shadow-lg shadow-purple-500/10'
          )}>
            <h3 className="font-semibold mb-3">Preferences</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Customize how the application looks and behaves to match your preferences.
            </p>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-muted-foreground" />
                <span>All preferences auto-save on change</span>
              </div>
              <div className="flex items-center gap-2">
                <Languages className="h-4 w-4 text-muted-foreground" />
                <span>Language changes require a page refresh</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}


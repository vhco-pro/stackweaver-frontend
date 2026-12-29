// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Globe, Palette, Languages, Clock, Layout } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Label } from '@/components/ui/label';
import { FieldHint } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Surface } from '@/components/ui/surface';
import { GENERAL_PREFERENCES_STORAGE_KEY } from '@/lib/timeFormat';
import { useRunDisplayPreferences } from '@/contexts/RunDisplayPreferencesContext';
import { useControlStyleSetting } from '@/contexts/ControlStyleContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useToastStyleSetting } from '@/contexts/ToastStyleContext';
import type { ControlStyle } from '@/lib/controlStyles';
import type { ToastStyle } from '@/lib/toastStyles';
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

const CONTROL_STYLE_OPTIONS: { value: ControlStyle; label: string; description: string }[] = [
  { value: 'modern', label: 'Modern (default)', description: 'Hairline controls with a soft fill' },
  { value: 'classic', label: 'Classic', description: 'The earlier bordered look' },
];

const TOAST_STYLE_OPTIONS: { value: ToastStyle; label: string; description: string }[] = [
  { value: 'frosted', label: 'Frosted (default)', description: 'A frosted card with a tinted status icon' },
  { value: 'glass', label: 'Glass', description: 'A glass card with a glow in the status colour' },
];

const PREFS_STORAGE_KEY = GENERAL_PREFERENCES_STORAGE_KEY;

interface GeneralPreferences {
  language: string;
  timezone: string;
  /** Set only by the time zone field: the saved zone is a choice, not the default (the Schedules editor's default). */
  timezoneChosen?: boolean;
  dateFormat: string;
  timeFormat: string;
  compactMode: boolean;
}

/** The time zone field's value while no zone is chosen: new schedules start in the browser's zone. */
const BROWSER_TIMEZONE = 'browser';

const defaultPreferences: GeneralPreferences = {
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
      const parsed = JSON.parse(stored) as Partial<GeneralPreferences> & { theme?: unknown };
      delete parsed.theme;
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
  const { theme, setTheme } = useTheme();
  const { style: toastStyle, setStyle: setToastStyle } = useToastStyleSetting();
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
          <Surface variant="panel" glow="purple" className="p-6">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Palette className="h-5 w-5 text-indigo-500" />
              Appearance
            </h3>
            
            <div className="space-y-4">
              <div>
                <Label id="theme-label" className="mb-2 block">Theme</Label>
                <SegmentedControl
                  aria-labelledby="theme-label"
                  classicLook="tiles"
                  className="grid grid-cols-3 gap-3"
                  options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]}
                  value={theme}
                  onValueChange={setTheme}
                />
              </div>

              <div>
                <Label id="control-style-label" className="mb-1 block">Control style</Label>
                <FieldHint id="control-style-hint" className="mb-2">
                  How buttons, search fields and menus look across the app.
                </FieldHint>
                <RadioGroup
                  className="grid grid-cols-1 gap-3 space-y-0 sm:grid-cols-2"
                  classicLook="tiles"
                  aria-labelledby="control-style-label"
                  aria-describedby="control-style-hint"
                  value={controlStyle}
                  onValueChange={(value) => { setControlStyle(value as ControlStyle); }}
                >
                  {CONTROL_STYLE_OPTIONS.map((option) => (
                    <RadioOption key={option.value} value={option.value} label={option.label} description={option.description} />
                  ))}
                </RadioGroup>
              </div>

              {/* The Classic style keeps its one toast, so only Modern offers the choice. */}
              {controlStyle === 'modern' && (
                <div>
                  <Label id="toast-style-label" className="mb-1 block">Notifications</Label>
                  <FieldHint id="toast-style-hint" className="mb-2">
                    How the status messages at the bottom of the screen look.
                  </FieldHint>
                  <RadioGroup
                    className="grid grid-cols-1 gap-3 space-y-0 sm:grid-cols-2"
                    classicLook="tiles"
                    aria-labelledby="toast-style-label"
                    aria-describedby="toast-style-hint"
                    value={toastStyle}
                    onValueChange={(value) => { setToastStyle(value as ToastStyle); }}
                  >
                    {TOAST_STYLE_OPTIONS.map((option) => (
                      <RadioOption key={option.value} value={option.value} label={option.label} description={option.description} />
                    ))}
                  </RadioGroup>
                </div>
              )}
            </div>
          </Surface>

          {/* Language & Region */}
          <Surface variant="panel" glow="purple" className="p-6">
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
                  value={preferences.timezoneChosen ? preferences.timezone : BROWSER_TIMEZONE}
                  onChange={(value) => setPreferences(prev => (value === BROWSER_TIMEZONE
                    ? { ...prev, timezone: defaultPreferences.timezone, timezoneChosen: false }
                    : { ...prev, timezone: value, timezoneChosen: true }))}
                  options={[{ value: BROWSER_TIMEZONE, label: `Browser time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'})` }, { value: 'UTC', label: 'UTC' }, { value: 'America/New_York', label: 'Eastern Time (ET)' }, { value: 'America/Chicago', label: 'Central Time (CT)' }, { value: 'America/Denver', label: 'Mountain Time (MT)' }, { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' }, { value: 'Europe/London', label: 'London (GMT)' }, { value: 'Europe/Paris', label: 'Paris (CET)' }, { value: 'Asia/Tokyo', label: 'Tokyo (JST)' }]}
                />
              </div>
            </div>
          </Surface>

          {/* Date & Time */}
          <Surface variant="panel" glow="purple" className="p-6">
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
                <Label id="time-format-label" className="mb-2 block">Time Format</Label>
                <SegmentedControl
                  aria-labelledby="time-format-label"
                  classicLook="tiles"
                  className="grid grid-cols-2 gap-3"
                  options={[{ value: '12h', label: '12h' }, { value: '24h', label: '24h' }]}
                  value={preferences.timeFormat}
                  onValueChange={(timeFormat) => setPreferences(prev => ({ ...prev, timeFormat }))}
                />
              </div>
            </div>
          </Surface>

          {/* Display Options */}
          <Surface variant="panel" glow="purple" className="p-6">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Layout className="h-5 w-5 text-indigo-500" />
              Display Options
            </h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Compact Mode</div>
                  <FieldHint>
                    Reduce spacing and padding for a more compact view
                  </FieldHint>
                </div>
                <Switch classicLook="indigo-violet"
                  checked={preferences.compactMode}
                  onCheckedChange={() => setPreferences(prev => ({ ...prev, compactMode: !prev.compactMode }))}
                  aria-label="Compact Mode"
                />
              </div>
            </div>
          </Surface>

          {/* Run Display Options */}
          <Surface variant="panel" glow="purple" className="p-6">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Layout className="h-5 w-5 text-indigo-500" />
              Run Display Options
            </h3>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Action Text</div>
                  <FieldHint>
                    Display text labels next to action icons (Create, Update, Delete, Replace)
                  </FieldHint>
                </div>
                <Switch classicLook="indigo-violet"
                  checked={runDisplayPrefs.showActionText}
                  onCheckedChange={() => updateRunDisplayPref('showActionText', !runDisplayPrefs.showActionText)}
                  aria-label="Show Action Text"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Total Changes Badge</div>
                  <FieldHint>
                    Display the total changes summary badge in run details
                  </FieldHint>
                </div>
                <Switch classicLook="indigo-violet"
                  checked={runDisplayPrefs.showTotalChangesBadge}
                  onCheckedChange={() => updateRunDisplayPref('showTotalChangesBadge', !runDisplayPrefs.showTotalChangesBadge)}
                  aria-label="Show Total Changes Badge"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">Show Terminal During Planning</div>
                  <FieldHint>
                    Display live terminal output during plan phase (default: spinner view)
                  </FieldHint>
                </div>
                <Switch classicLook="indigo-violet"
                  checked={runDisplayPrefs.showTerminalDuringPlanning}
                  onCheckedChange={() => updateRunDisplayPref('showTerminalDuringPlanning', !runDisplayPrefs.showTerminalDuringPlanning)}
                  aria-label="Show Terminal During Planning"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">JSON String Color</div>
                  <FieldHint>
                    Color for JSON strings in syntax highlighting (white for better visibility/accessibility)
                  </FieldHint>
                </div>
                <SegmentedControl
                  aria-label="JSON String Color"
                  classicLook="pills"
                  options={[{ value: 'green', label: 'Green' }, { value: 'white', label: 'White' }]}
                  value={runDisplayPrefs.jsonStringColor}
                  onValueChange={(color) => updateRunDisplayPref('jsonStringColor', color)}
                />
              </div>
            </div>
          </Surface>

        </div>

        {/* Sidebar Info */}
        <div className="space-y-6">
          <Surface variant="panel" glow="purple" className="p-6">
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
          </Surface>
        </div>
      </div>
    </Page>
  );
}


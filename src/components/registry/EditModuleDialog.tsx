// Copyright (c) 2027 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Module } from '@/api/client';

interface Props {
  module: Module;
  onClose: () => void;
  onSave: (changes: { description?: string; auto_publish_tags?: boolean }) => Promise<void>;
}

/** Edits what a module keeps besides its repository. Only the fields that changed are sent. */
export function EditModuleDialog({ module, onClose, onSave }: Props) {
  const [description, setDescription] = useState(module.description ?? '');
  const [autoPublishTags, setAutoPublishTags] = useState(module.auto_publish_tags);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const descriptionChanged = description !== (module.description ?? '');
  const tagsChanged = autoPublishTags !== module.auto_publish_tags;

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit module</DialogTitle>
          <DialogDescription>The name, provider and published versions stay as they are.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          setError('');
          void onSave({
            ...(descriptionChanged && { description: description.trim() }),
            ...(tagsChanged && { auto_publish_tags: autoPublishTags }),
          }).then(onClose).catch((err: unknown) => {
            setError(err instanceof Error ? err.message : 'Could not save the module.');
            setSaving(false);
          });
        }}>
          <fieldset disabled={saving} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-module-description">Description</Label>
              <Input id="edit-module-description" value={description} onChange={event => { setDescription(event.target.value); }}
                placeholder="Brief description of what this module does" />
            </div>
            {module.vcs_connection_id && (
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <Checkbox id="edit-module-auto-publish" checked={autoPublishTags} disabled={saving}
                    onCheckedChange={checked => { setAutoPublishTags(checked === true); }} />
                  <Label variant="choice" htmlFor="edit-module-auto-publish">
                    Automatically publish versions when Git tags are pushed
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground">Versions that are already published stay available.</p>
              </div>
            )}
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <GradientButton ramp="app" className="w-auto px-4 py-2" type="submit" disabled={saving || (!descriptionChanged && !tagsChanged)}>
              {saving ? 'Saving module…' : 'Save module'}
            </GradientButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { GitHubInstallationChoices } from '@/lib/vcs';

// Mounted on every page, so the dialog and the API client it calls load only when there are
// accounts to offer.
const Chooser = lazy(() => import('@/components/vcs/GitHubInstallationChooser'));

/**
 * The GitHub accounts a person can connect, offered on the page they started from when the App is
 * already installed. GitHub's installation page gives such a person no way back, so it is opened
 * only to install on another account. The App's callback page hands the choices over in history
 * state, which closing the dialog and leaving for GitHub clear, so Back does not offer an old list.
 */
export function GitHubInstallationsDialog() {
  const location = useLocation();
  const navigate = useNavigate();
  const carried = location.state as { githubInstallations?: GitHubInstallationChoices } | null;
  const choices = carried?.githubInstallations;
  if (!choices) return null;
  const close = () => {
    void navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
  };
  return (
    <Suspense fallback={null}>
      <Chooser key={choices.state} choices={choices} onClose={close} />
    </Suspense>
  );
}

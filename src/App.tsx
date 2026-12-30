// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.
import { BrowserRouter, matchRoutes, useLocation, useRoutes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { config } from '@/config';
import { Toaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { NotificationProvider, useNotifications } from '@/contexts/NotificationContext';
import { RunDisplayPreferencesProvider } from '@/contexts/RunDisplayPreferencesContext';
import { ControlStyleProvider } from '@/contexts/ControlStyleContext';
import { ToastStyleProvider } from '@/contexts/ToastStyleContext';
import { NotificationContainer } from '@/components/notifications/NotificationContainer';
import { ConnectionStatus } from '@/components/ConnectionStatus';
import { GitHubInstallationsDialog } from '@/components/vcs/GitHubInstallationsDialog';
import { RoutePreloadProvider } from '@/components/routes/RoutePreloadContext';
import { preloadRoute } from '@/components/routes/preloadRoute';
import { appRoutes } from './appRoutes';
import { ProductDocsEnvironment } from '@/lib/productDocsEnvironment';

function AppRoutes() {
  const location = useLocation();
  for (const match of matchRoutes(appRoutes, location) ?? []) void preloadRoute(match.route.element);
  const content = useRoutes(appRoutes);
  return content;
}

function AppContent() {
  const { notifications, dismissNotification } = useNotifications();
  return (
    <BrowserRouter basename={config.basePath}>
      <ProductDocsEnvironment>
      <RoutePreloadProvider routes={appRoutes}>
        <div className="min-h-screen bg-background">
          <NotificationContainer notifications={notifications} onDismiss={dismissNotification} />
          <ConnectionStatus />
          <AppRoutes />
          {/* Opens on whichever page a GitHub connection was started from. */}
          <GitHubInstallationsDialog />
          <Toaster />
        </div>
      </RoutePreloadProvider>
      </ProductDocsEnvironment>
    </BrowserRouter>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <ControlStyleProvider>
      <ToastStyleProvider>
        <AuthProvider>
          <NotificationProvider>
            <RunDisplayPreferencesProvider>
              <AppContent />
            </RunDisplayPreferencesProvider>
          </NotificationProvider>
        </AuthProvider>
      </ToastStyleProvider>
      </ControlStyleProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;

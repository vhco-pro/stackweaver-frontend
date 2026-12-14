// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { PageMetadata } from '@/components/blog/PageMetadata';
import { DocsEnvironmentContext } from '@/components/docs/DocsEnvironment';
import { stackweaverDocsCodeBlocks } from '@/lib/docsPresentation';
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
import { RoutePreloadProvider } from '@/components/routes/RoutePreloadContext';
import { preloadRoute } from '@/components/routes/preloadRoute';
import { appRoutes } from './appRoutes';

function AppRoutes() {
  const location = useLocation();
  for (const match of matchRoutes(appRoutes, location) ?? []) void preloadRoute(match.route.element);
  const content = useRoutes(appRoutes);
  return <><PageMetadata key={location.pathname} path={location.pathname}/>{content}</>;
}

function AppContent() {
  const { notifications, dismissNotification } = useNotifications();
  return (
    <BrowserRouter basename={config.basePath}>
      <RoutePreloadProvider routes={appRoutes}>
        <div className="min-h-screen bg-background">
          <NotificationContainer notifications={notifications} onDismiss={dismissNotification} />
          <ConnectionStatus />
          <AppRoutes />
          <Toaster />
        </div>
      </RoutePreloadProvider>
    </BrowserRouter>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <ControlStyleProvider>
      <ToastStyleProvider>
        <DocsEnvironmentContext.Provider value={{basePath:config.basePath,staticRender:false,codeBlocks:stackweaverDocsCodeBlocks}}>
        <AuthProvider>
          <NotificationProvider>
            <RunDisplayPreferencesProvider>
              <AppContent />
            </RunDisplayPreferencesProvider>
          </NotificationProvider>
        </AuthProvider>
      </DocsEnvironmentContext.Provider>
      </ToastStyleProvider>
      </ControlStyleProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;

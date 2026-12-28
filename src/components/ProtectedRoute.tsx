// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { Navigate, useHref, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { RETURN_URL_KEY } from '@/contexts/authSession';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { session, loading } = useAuth();
  const location = useLocation();
  const returnPath = useHref(location);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    // The callback uses a full navigation, so save the browser path including the router basename.
    // Skip auth routes so sign-in cannot return to its own entry page.
    if (!location.pathname.startsWith('/auth/')) {
      sessionStorage.setItem(RETURN_URL_KEY, returnPath);
    }
    return <Navigate to="/auth/login" replace />;
  }

  return <>{children}</>;
}

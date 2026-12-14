// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
import { FileQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageEmptyState } from '@/components/layout/PageEmptyState';
import { Button } from '@/components/ui/button';

/** The product's answer to an address it does not serve. It sits outside the application shell. */
export function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <PageEmptyState
        icon={FileQuestion}
        title="Page not found"
        description="This address is not part of Stackweaver."
        action={<Button asChild><Link to="/dashboard">Go to the dashboard</Link></Button>}
      />
    </main>
  );
}

// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { type NotificationItem, type NotificationType } from '@/components/notifications/NotificationToast';
import { useControlStyle } from '@/contexts/ControlStyleContext';
import { toast } from '@/lib/toast';

interface NotificationContextType {
  showNotification: (title: string, message?: string, type?: NotificationType, duration?: number) => void;
  notifications: NotificationItem[];
  dismissNotification: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

/**
 * Activity notifications. In the Classic style they keep their own top-right toast
 * (NotificationContainer), exactly as before; in the Modern style they are raised through the
 * shared toast, so there is one toast system with one position, timing and pause rule (owner
 * decision, 2026-12-14; docs/internal/analysis/toast-inventory.md). Either way the browser
 * notification is shown when its permission is already granted.
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const modern = useControlStyle() === 'modern';

  const showNotification = useCallback((
    title: string,
    message?: string,
    type: NotificationType = 'info',
    requestedDuration?: number
  ) => {
    const id = `notification-${Date.now()}-${Math.random()}`;
    const duration = requestedDuration ?? 5000;

    if (modern) {
      // The shared toast times it by severity and length unless the caller set a duration.
      toast[type](title, { description: message, duration: requestedDuration });
    } else {
      const notification: NotificationItem = {
        id,
        title,
        message,
        type,
        duration,
      };
      setNotifications((prev) => [...prev, notification]);
      console.log(`[NotificationContext] Added notification: ${title}`, notification);
    }

    // Show a browser notification only when the permission is already granted. It is never asked for
    // here: browsers allow that only from a user action, so the notification bell asks when opened.
    if ('Notification' in window && window.Notification.permission === 'granted') {
      try {
        const browserNotification = new window.Notification(title, {
          body: message,
          icon: '/favicon.ico',
          tag: id, // Prevent duplicate notifications
          requireInteraction: false,
        });

        browserNotification.onclick = () => {
          window.focus();
          browserNotification.close();
        };

        // Auto-close browser notification after duration
        if (duration > 0) {
          setTimeout(() => {
            browserNotification.close();
          }, duration);
        }
      } catch (err) {
        console.warn('Failed to show browser notification:', err);
      }
    }
  }, [modern]);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  return (
    <NotificationContext.Provider value={{ showNotification, notifications, dismissNotification }}>
      {children}
    </NotificationContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNotifications() {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
}



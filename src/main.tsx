// Copyright (c) 2025 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyControlStyleAttribute, readStoredControlStyle } from './contexts/ControlStyleContext'
import { applyToastStyleAttribute, readStoredToastStyle } from './contexts/ToastStyleContext'

// The control style token is on <html> before the first render (Settings, Preferences).
applyControlStyleAttribute(readStoredControlStyle())
// So is the toast style (Settings, Preferences, Notifications).
applyToastStyleAttribute(readStoredToastStyle())

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

start()

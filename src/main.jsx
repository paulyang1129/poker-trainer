import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import ErrorBoundary from './components/shared/ErrorBoundary'
import './fonts.css'
import './index.css'
import { startCloud } from './platform/cloudSync'
import { startWebApp } from './platform/webApp'
import { startErrorReports } from './platform/errorReports'
import { startReminders } from './platform/reminders'
import { startNativeApp } from './platform/nativeStart'


startWebApp()

// In the iPhone and Android app, saved data comes back from native storage
// before anything reads it (platform/nativeStart.js; nothing happens on the
// website). Then a device signed in to cloud save catches up with its save
// (at most a couple of seconds), so every screen starts from the newest progress.
startNativeApp().catch(() => {}).then(() => {
  startErrorReports()
  startReminders()
  return startCloud()
}).finally(() => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
))

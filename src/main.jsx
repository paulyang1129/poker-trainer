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

startWebApp()
startErrorReports()
startReminders()

// A device signed in to cloud save catches up with its save first (at most a
// couple of seconds), so every screen starts from the newest progress.
startCloud().finally(() => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
))

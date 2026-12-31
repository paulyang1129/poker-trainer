// Top-level safety net: if a screen throws while rendering (for example on
// damaged saved data), show a short panel with a Reload button instead of a
// blank page.
import { Component } from 'react';
import FeedbackForm from '../help/FeedbackForm';
import { reportError } from '../../platform/errorReports';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, report: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Keep the details in the console for debugging.
    console.error('App crashed:', error, info?.componentStack);
    // A short report with nothing personal in it (platform/errorReports.js).
    reportError(error, 'render');
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        data-testid="app-error"
        role="alert"
        className="min-h-screen flex items-center justify-center p-6 text-white"
        style={{ background: '#0d0d0f' }}
      >
        <div
          className="max-w-sm w-full text-center space-y-3 p-5"
          style={{ background: '#111114', border: '1px solid #1a1a22', borderRadius: 10 }}
        >
          <p className="text-lg font-bold">Something went wrong</p>
          <p className="text-sm text-gray-400">The app hit an error. Reloading usually fixes it.</p>
          <div className="flex gap-2 justify-center">
            <button
              data-testid="app-error-reload"
              onClick={() => window.location.reload()}
              className="lobby-btn px-4 py-2 text-sm font-bold"
            >
              Reload
            </button>
            {!this.state.report && (
              <button data-testid="app-error-report" onClick={() => this.setState({ report: true })} className="lobby-btn-outline px-4 py-2 text-sm">
                Tell us what happened
              </button>
            )}
          </div>
          {this.state.report && (
            <div className="text-left pt-2">
              <FeedbackForm page={`error: ${String(this.state.error?.message || '').slice(0, 80)}`} startKind="problem" />
            </div>
          )}
        </div>
      </div>
    );
  }
}

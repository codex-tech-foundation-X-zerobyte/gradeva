import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Last line of defence: if any screen throws while rendering, show a plain message with a way back instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Screen crashed:', error.message, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="center-card" role="alert">
        <h1>Something went wrong</h1>
        <p>This screen could not be shown. Your information is safe. Please reload the page. If it keeps happening, tell your school or Gradeva support.</p>
        <p><button className="btn primary" onClick={() => window.location.assign('/')}>Reload</button></p>
      </main>
    );
  }
}

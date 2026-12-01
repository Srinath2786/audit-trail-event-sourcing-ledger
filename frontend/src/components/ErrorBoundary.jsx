import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) { console.error('UI error:', error.message); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-xl font-semibold text-white">Something went wrong</h1>
        <p className="max-w-sm text-sm text-slate-400">The page hit an unexpected error. Reloading usually fixes it.</p>
        <button className="btn-primary" onClick={() => window.location.reload()}>Reload page</button>
      </div>
    );
  }
}

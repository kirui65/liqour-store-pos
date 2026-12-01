import { Component, StrictMode } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render failed:', error, info.componentStack);
  }

  render() {
    if (this.state.failed) return <StartupFailure />;
    return this.props.children;
  }
}

function StartupFailure() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-6">
      <section className="w-full max-w-md rounded-2xl bg-white p-7 text-center shadow-lg">
        <h1 className="text-xl font-bold text-gray-900">Liquor Store POS could not start</h1>
        <p className="mt-3 text-sm leading-6 text-gray-600">Reload the page to try again. If the problem continues, contact support.</p>
        <button type="button" onClick={() => window.location.reload()} className="btn btn-primary mt-5 h-11 w-full font-semibold">Reload page</button>
      </section>
    </main>
  );
}

const rootNode = document.getElementById('root');
if (!rootNode) throw new Error('The application root element is missing.');

const root = createRoot(rootNode);
root.render(
  <main className="flex min-h-screen items-center justify-center bg-stone-50" aria-label="Loading Liquor Store POS">
    <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-amber-600" />
  </main>,
);

void import('./App.tsx')
  .then(({ default: App }) => {
    root.render(
      <StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </StrictMode>,
    );
  })
  .catch(error => {
    console.error('Application startup failed:', error);
    root.render(<StartupFailure />);
  });

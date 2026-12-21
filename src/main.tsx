import { Component, ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to start the 3D engine on this device.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Aetheris launch error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#0b101d] p-6 text-center text-slate-100">
          <img
            src="/pwa-192x192.png"
            alt="Aetheris"
            className="mb-4 h-16 w-16 rounded-2xl border border-[#f6d57a]/35"
          />
          <h1 className="font-['Cinzel',serif] text-lg font-bold tracking-wide text-[#fef08a]">
            Aetheris Could Not Start
          </h1>
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-slate-300">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg border border-[#f6d57a]/45 bg-[#f6d57a]/15 px-5 py-2 text-xs font-semibold text-[#fef08a] transition hover:bg-[#f6d57a]/25"
          >
            Reload Game
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const SW_RELOAD_KEY = 'aetheris_sw_reloaded_once';

registerSW({
  immediate: true,
  onNeedReload() {
    // Prevent reload loops on cold PWA launch when an updated SW activates immediately.
    try {
      if (sessionStorage.getItem(SW_RELOAD_KEY) === '1') return;
      sessionStorage.setItem(SW_RELOAD_KEY, '1');
    } catch {
      return;
    }
    window.location.reload();
  },
  onRegisterError(error) {
    console.warn('Service worker registration skipped:', error);
  },
});

// Clear the one-shot reload guard once the page has been stable for a few seconds.
window.setTimeout(() => {
  try {
    sessionStorage.removeItem(SW_RELOAD_KEY);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}, 5000);

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);

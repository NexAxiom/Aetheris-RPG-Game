import { Download, Smartphone, Share2, MoreVertical, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

// Module-level store so SettingsMenu and the HUD button share the same deferred prompt
// even when SettingsMenu mounts after the browser fired beforeinstallprompt.
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
let globalListenersBound = false;

function notifyPromptListeners() {
  promptListeners.forEach((fn) => fn());
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  return Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

function bindGlobalInstallListeners() {
  if (globalListenersBound || typeof window === 'undefined') return;
  globalListenersBound = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyPromptListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    notifyPromptListeners();
  });
}

export function usePWAInstall() {
  const [isInstallable, setIsInstallable] = useState(() => sharedDeferredPrompt !== null);
  const [isInstalled, setIsInstalled] = useState(checkStandalone);
  const [isIOS] = useState(checkIsIOS);

  useEffect(() => {
    bindGlobalInstallListeners();
    const sync = () => {
      setIsInstallable(sharedDeferredPrompt !== null);
      setIsInstalled(checkStandalone());
    };
    sync();
    promptListeners.add(sync);

    const media = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setIsInstalled(checkStandalone());
    media?.addEventListener?.('change', onDisplayChange);

    return () => {
      promptListeners.delete(sync);
      media?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = sharedDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      sharedDeferredPrompt = null;
      notifyPromptListeners();
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, []);

  return { isInstallable, isInstalled, isIOS, install };
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}

interface PWAInstallButtonProps {
  variant?: 'settings' | 'hud';
}

export function PWAInstallButton({ variant = 'settings' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [showGuide]);

  if (isInstalled) return null;

  // Keep gameplay HUD uncluttered unless the browser provides a native one-tap install prompt.
  if (variant === 'hud' && !isInstallable) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'hud' ? (
        <button
          id="pwa-install-hud-btn"
          type="button"
          className="icon-circle-btn"
          onClick={handleClick}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          aria-label="Install Aetheris App"
          title="Install App"
        >
          <Download size={17} strokeWidth={2.1} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="settings-secondary-btn inline-flex items-center justify-center gap-2 border-[#f6d57a]/45 text-[#fef08a] hover:bg-[#f6d57a]/15"
          onClick={handleClick}
        >
          <Download size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>{isInstallable ? 'Install App' : 'How to Install App'}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#060913]/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Install Aetheris"
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-md rounded-xl border border-[#f6d57a]/35 bg-[#0d1424]/95 p-5 text-slate-100 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Aetheris icon"
                  className="h-11 w-11 rounded-xl border border-[#f6d57a]/30 object-cover"
                />
                <div>
                  <h3 className="font-['Cinzel',serif] text-base font-bold tracking-wide text-[#fef08a]">
                    Install Aetheris
                  </h3>
                  <p className="text-xs text-slate-300">
                    Play fullscreen offline from your home screen
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 transition hover:bg-white/15"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-relaxed text-slate-200">
              {isIOS ? (
                <div className="rounded-lg border border-sky-400/25 bg-sky-500/10 p-3">
                  <div className="mb-1.5 flex items-center gap-2 font-semibold text-sky-200">
                    <Share2 size={14} aria-hidden="true" />
                    <span>iPhone / iPad (Safari)</span>
                  </div>
                  <ol className="list-decimal space-y-1 pl-4 text-slate-200">
                    <li>Tap the <strong>Share</strong> icon in Safari.</li>
                    <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> to launch Aetheris fullscreen.</li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-lg border border-[#f6d57a]/25 bg-[#f6d57a]/10 p-3">
                  <div className="mb-1.5 flex items-center gap-2 font-semibold text-[#fef08a]">
                    <Smartphone size={14} aria-hidden="true" />
                    <span>Android (Chrome)</span>
                  </div>
                  <ol className="list-decimal space-y-1 pl-4 text-slate-200">
                    <li>
                      Tap the browser menu{' '}
                      <MoreVertical size={12} className="inline align-middle text-slate-300" aria-hidden="true" />{' '}
                      in the top-right corner.
                    </li>
                    <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                    <li>Confirm to add Aetheris right beside your apps.</li>
                  </ol>
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                No APK file needed — installs directly from your browser with automatic updates and offline support.
              </p>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="rounded-lg border border-[#f6d57a]/40 bg-[#f6d57a]/15 px-4 py-1.5 text-xs font-semibold text-[#fef08a] transition hover:bg-[#f6d57a]/25"
                onClick={() => setShowGuide(false)}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="pointer-events-none fixed left-1/2 top-2 z-[950] flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-300/35 bg-[#101828]/90 px-3 py-1 text-[11px] font-semibold tracking-wide text-amber-200 shadow-lg backdrop-blur-sm"
      role="status"
      aria-live="polite"
    >
      <WifiOff size={12} aria-hidden="true" />
      <span>Offline Mode</span>
    </div>
  );
}

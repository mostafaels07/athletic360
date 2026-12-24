// The platform on a phone's home screen: the service worker (public/sw.js) and "Add to home screen".
import { useEffect, useState } from 'react';

const NEWS = 'a360-install';
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPhones and iPads give notifications only to apps on the home screen. */
export const needsHomeScreen = () => iPhone && !installed();

// Not in a file opened from disk or a page shown inside another page: neither can have one.
const possible = 'serviceWorker' in navigator && isSecureContext && location.protocol.startsWith('http') && window.top === window.self;
export const worker: Promise<ServiceWorkerRegistration | undefined> =
  possible ? navigator.serviceWorker.register('./sw.js').catch(() => undefined) : Promise.resolve(undefined);

interface InstallPrompt extends Event { prompt(): Promise<unknown> }
let waiting: InstallPrompt | null = null;
const set = (e: InstallPrompt | null) => { waiting = e; dispatchEvent(new Event(NEWS)); };
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as InstallPrompt); });
addEventListener('appinstalled', () => set(null));

/** How this phone adds the platform to its home screen: with our button, by hand (iPhone), or not (done, or not possible). */
export function useInstall(): { how: 'button' | 'by hand' | null; install(): void } {
  const [, redraw] = useState(0);
  useEffect(() => {
    const on = () => redraw((n) => n + 1);
    addEventListener(NEWS, on);
    return () => removeEventListener(NEWS, on);
  }, []);
  return {
    how: installed() ? null : waiting ? 'button' : iPhone && possible ? 'by hand' : null,
    install() { void waiting?.prompt(); set(null); }, // a browser lets each prompt be used once
  };
}

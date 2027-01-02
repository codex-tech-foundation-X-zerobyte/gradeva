import { useEffect, useState } from 'react';
import type { AppKey } from './tenant';

interface InstallEvent extends Event { prompt: () => Promise<void> }

// The browser fires this once, early, so it is captured here at start-up and kept until a screen asks for it.
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; listeners.forEach((l) => l()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()); });
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

/** Points the page at this app's own manifest, so admin, staff, parent and student install as four separate apps. */
export function useAppManifest(app: AppKey, slug: string | null) {
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) { link = document.createElement('link'); link.rel = 'manifest'; document.head.appendChild(link); }
    // Never downgrade a school install to the generic manifest: if this launch has no slug in the
    // address, fall back to the remembered school, or Chrome's manifest update renames the
    // installed app from "<School> Staff" to "Gradeva Staff".
    let remembered: string | null = null;
    try { remembered = localStorage.getItem('gradeva.school'); } catch { /* storage can be blocked */ }
    const effective = slug ?? (app === 'admin' ? null : remembered);
    link.href = `/api/manifest?app=${app}${effective ? `&school=${encodeURIComponent(effective)}` : ''}`;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta && app === 'admin') meta.content = '#2F3FA8';
  }, [app, slug]);
}

export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const nav = navigator as Navigator & { standalone?: boolean };
  const standalone = window.matchMedia('(display-mode: standalone)').matches || Boolean(nav.standalone);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return {
    standalone, ios, canInstall: Boolean(deferred),
    install: async () => { if (deferred) { await deferred.prompt(); deferred = null; listeners.forEach((l) => l()); } },
  };
}

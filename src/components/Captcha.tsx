import { useEffect, useRef } from 'react';

// Cloudflare Turnstile ("I am not a robot"). Shown only when VITE_TURNSTILE_SITE_KEY is set; without it the form works as before.
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
export const captchaOn = Boolean(SITE_KEY);

type Turnstile = { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: Turnstile; onloadTurnstile?: () => void } }

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true; s.onload = () => resolve(); s.onerror = () => { loading = null; reject(new Error('captcha script failed')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** `onToken` gets the one-time token when the visitor passes the check, and null when it expires. Change `resetKey` to ask for a new check (a token works once). */
export function Captcha({ onToken, resetKey = 0 }: { onToken: (token: string | null) => void; resetKey?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SITE_KEY) return;
    let id: string | undefined; let gone = false;
    onToken(null);
    loadScript().then(() => {
      if (gone || !box.current || !window.turnstile) return;
      id = window.turnstile.render(box.current, { sitekey: SITE_KEY, callback: (t: string) => onToken(t), 'expired-callback': () => onToken(null), 'error-callback': () => onToken(null) });
    }).catch(() => onToken(null));
    return () => { gone = true; if (id && window.turnstile) window.turnstile.remove(id); };
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!SITE_KEY) return null;
  return <div ref={box} className="captcha" aria-label="Security check" />;
}

import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'gradeva-theme';

function read(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage blocked: fall through to the system setting */ }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Sets the theme on <html>. With animate, colours fade for half a second. */
export function applyTheme(theme: Theme, animate = false) {
  if (typeof document === 'undefined') return; // imported outside a browser (tests, tooling)
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-anim');
    window.setTimeout(() => root.classList.remove('theme-anim'), 650);
  }
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#090E1E' : '#F2F4F8');
}

applyTheme(read()); // runs at start-up so the page never flashes the wrong theme

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const toggle = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
    setTheme(next);
  }, []);
  return { theme, toggle };
}

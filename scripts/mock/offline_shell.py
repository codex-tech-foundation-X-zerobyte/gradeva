"""Reopening the app with no signal. Builds nothing itself: run `npx vite build` first, this serves dist with `vite preview` so the real
service worker is used (it does not exist in the dev server). A teacher opens the register online once, the network is cut, the page is
reloaded, and the register must still open, show the cached class, take marks and queue them.
Usage: python3 scripts/mock/offline_shell.py"""
import sys, os, json, subprocess, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
src = open(os.path.join(HERE, 'shots.py')).read().replace('\nmain()\n', '\n')
ns = {'__file__': os.path.join(HERE, 'shots.py')}; exec(compile(src, 'shots.py', 'exec'), ns)
session, BASE, ensure_servers, up = ns['session'], ns['BASE'], ns['ensure_servers'], ns['up']
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what); (None if ok else fails.append(what))

def main():
    prev = None
    if not up('http://127.0.0.1:5173/'): prev = subprocess.Popen(['node', 'node_modules/vite/bin/vite.js', 'preview', '--port', '5173', '--host', '127.0.0.1', '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    procs = ensure_servers()
    try:
        with sync_playwright() as p:
            br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
            ctx.add_init_script(f"localStorage.setItem('gradeva-theme','light');localStorage.setItem('gradeva-policy-seen','2026-12-07');localStorage.setItem('sb-localhost-auth-token', {json.dumps(session('teacher'))});")
            pg = ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            url = BASE + '/staff/teacher/attendance?school=greenfield'
            pg.goto(url, wait_until='networkidle')
            pg.evaluate("() => navigator.serviceWorker.ready.then(() => true)")
            pg.reload(wait_until='networkidle')  # now the worker controls the page
            check(pg.evaluate("() => !!navigator.serviceWorker.controller"), 'online: the service worker is running and controls the page')
            pg.locator('select[aria-label=Class]').select_option(label='Primary 4'); pg.wait_for_selector('text=Mark everyone present')
            pupils = pg.locator('tbody tr').count(); pg.wait_for_timeout(3000)  # the app fetches its other screens in the background shortly after opening
            # No signal: stop the servers so every request is refused. (Playwright's own offline switch does not reach the service worker.)
            for pr in procs + ([prev] if prev else []): pr.terminate()
            time.sleep(1.5)
            pg.reload(wait_until='domcontentloaded'); pg.wait_for_timeout(7000)  # a screen with a saved copy gives up on a dead connection after 4 seconds
            body = pg.inner_text('body') if pg.locator('body').count() else ''; print('url after offline reload:', pg.url)
            check('offline' not in pg.title().lower() and 'Register' in body or 'Choose a class' in body or 'Attendance' in body, 'offline: reloading the page opens the app, not a browser error page')
            pg.screenshot(path='/tmp/offline-reload.png')
            have = pg.locator('select[aria-label=Class]').count() > 0
            check(have, 'offline: the register screen is there after reload (' + body[:60].replace('\n', ' | ') + ')')
            if have:
                opts = pg.locator('select[aria-label=Class] option').all_inner_texts()
                check('Primary 4' in opts, f'offline: the teacher\'s class list came from the phone ({opts})')
                if 'Primary 4' in opts:
                    pg.locator('select[aria-label=Class]').select_option(label='Primary 4')
                    t0 = time.time()
                    try: pg.wait_for_function('(n) => document.querySelectorAll("tbody tr").length >= n', arg=pupils, timeout=8000)
                    except Exception: pass
                    print(f'  (register took {time.time() - t0:.1f}s to appear from the saved copy)')
                    n = pg.locator('tbody tr').count()
                    check(n == pupils and n > 0, f'offline: the class register lists all {pupils} pupils from the phone (got {n})')
                    if n:
                        pg.get_by_text('Mark everyone present').click(); pg.get_by_role('button', name='Save register').click(); pg.wait_for_timeout(800)
                        q = pg.evaluate("() => JSON.parse(localStorage.getItem('gradeva-offline-queue') || '[]')")
                        check(len(q) == 1 and len(q[0]['rows']) == pupils, 'offline: marks taken after the reload are queued')
            check(not errs, f'no script errors while offline ({errs[:1]})')
            br.close()
    finally:
        for pr in procs + ([prev] if prev else []): pr.terminate()
    print(f"\n{len(fails)} failed"); sys.exit(1 if fails else 0)
main()

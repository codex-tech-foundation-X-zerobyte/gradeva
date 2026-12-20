"""Open EVERY screen of EVERY role against the mock backend and report problems.
Checks per screen: console/page errors, and (at phone width) anything that makes the page scroll sideways.
Usage: python3 scripts/mock/audit.py <outdir> [role ...]      (needs vite on :5173 and the mock on :54321)
"""
import sys, re, json, os
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
import importlib.util
spec = importlib.util.spec_from_file_location('shots', os.path.join(os.path.dirname(__file__), 'shots.py'))
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')).read().replace('\nmain()\n', '\n')  # reuse session()/USERS without running
ns = {'__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')}; exec(compile(src, 'shots.py', 'exec'), ns)
session, USERS, BASE = ns['session'], ns['USERS'], ns['BASE']

roles_ts = open(os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'lib', 'roles.ts')).read()
NAV = {}
for m in re.finditer(r"^\s+(\w+): \[((?:'[^']+',?\s*)+)\],?$", roles_ts, re.M):
    NAV[m.group(1)] = re.findall(r"'([^']+)'", m.group(2))
to_path = lambda s: re.sub(r'\s+', '-', s.lower())

def url(role, label):
    p = to_path(label)
    if role == 'super': return f'/admin/{p}'
    if role in ('parent', 'student'): return f'/{role}/{p}?school=greenfield'
    return f'/staff/{role}/{p}?school=greenfield'

OVERFLOW_JS = """() => { const W = document.documentElement.clientWidth; const bad = [];
  for (const el of document.querySelectorAll('.page *')) { const r = el.getBoundingClientRect(); if (r.width && r.right > W + 1 && !el.closest('[class*="scroll"], .card:has(table), .step, .table-wrap')) { bad.push(el.tagName.toLowerCase() + '.' + (el.className && el.className.baseVal === undefined ? String(el.className).split(' ')[0] : '') + ' right=' + Math.round(r.right)); if (bad.length > 3) break; } }
  return { sw: document.documentElement.scrollWidth, W, bad }; }"""

ensure_servers = ns['ensure_servers']
import re
# Words that should never be on screen: a value that was never there (undefined, NaN) shown as if it were text.
LEAK = re.compile(r'\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]|Invalid Date|\bnull\b|NaN%|\u20a6\s?-?NaN')

def main():
    procs = ensure_servers()
    try: run()
    finally:
        for pr in procs: pr.terminate()

def run():
    out = sys.argv[1]; only = sys.argv[2:] or list(NAV); os.makedirs(out, exist_ok=True)
    rows = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        for role in only:
            for label in NAV[role]:
                rec = {'role': role, 'screen': label, 'errors': [], 'overflow': None, 'leak': None}
                for tag, vp in (('d', {'width': 1280, 'height': 800}), ('m', {'width': 390, 'height': 844})):
                    ctx = br.new_context(viewport=vp)
                    ctx.add_init_script(f"localStorage.setItem('gradeva-theme','light');localStorage.setItem('gradeva-policy-seen','2026-12-07');localStorage.setItem('sb-localhost-auth-token', {json.dumps(session(role))});")
                    pg = ctx.new_page(); errs = []
                    pg.on('pageerror', lambda e, errs=errs: errs.append(f'pageerror: {e}'))
                    pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
                    try:
                        pg.goto(BASE + url(role, label), wait_until='networkidle', timeout=20000); pg.wait_for_timeout(700)
                        if tag == 'd':
                            m = LEAK.search(pg.inner_text('body'))
                            if m: rec['leak'] = m.group(0)
                        if tag == 'm':
                            o = pg.evaluate(OVERFLOW_JS)
                            if o['sw'] > o['W'] + 1 or o['bad']: rec['overflow'] = o
                        pg.screenshot(path=f"{out}/{role}__{to_path(label)}__{tag}.png")
                    except Exception as e: errs.append(f'nav: {str(e)[:80]}')
                    rec['errors'] += errs[:2]; ctx.close()
                rows.append(rec)
                flag = ('ERR ' + rec['errors'][0][:90]) if rec['errors'] else ('OVERFLOW %s' % rec['overflow']['bad'][:2] if rec['overflow'] else ('SHOWS ' + repr(rec['leak']) if rec['leak'] else 'ok'))
                print(f"{role:9} {label:26} {flag}", flush=True)
        br.close()
    json.dump(rows, open(f'{out}/audit.json', 'w'), indent=1)
    bad = [r for r in rows if r['errors'] or r['overflow'] or r['leak']]
    print(f'\n{len(rows)} screens, {len(bad)} with problems')
main()

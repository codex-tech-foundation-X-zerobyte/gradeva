"""Screenshot the running app against the mock backend.
Usage: python3 scripts/mock/shots.py <outdir> [scene names...]   (needs: vite on :5173, mock on :54321)
"""
import sys, json, base64, time, os
from playwright.sync_api import sync_playwright

BASE = 'http://127.0.0.1:5173'
USERS = {'owner': 'a000-0000-4000-8000-000000000001', 'principal': 'a000-0000-4000-8000-000000000002', 'bursar': 'a000-0000-4000-8000-000000000003',
         'registrar': 'a000-0000-4000-8000-000000000004', 'teacher': 'a000-0000-4000-8000-000000000005', 'parent': 'a000-0000-4000-8000-000000000006',
         'student': 'a000-0000-4000-8000-000000000007', 'super': 'a000-0000-4000-8000-000000000009'}
D = {'width': 1440, 'height': 900}; M = {'width': 390, 'height': 844}; T = {'width': 820, 'height': 1100}

def session(role):
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b'=').decode()
    exp = int(time.time()) + 86400 * 30
    tok = f"{b({'alg': 'HS256'})}.{b({'sub': USERS[role], 'email': role + '@mock.test', 'exp': exp, 'role': 'authenticated'})}.sig"
    return json.dumps({'access_token': tok, 'refresh_token': 'r', 'expires_at': exp, 'expires_in': 86400, 'token_type': 'bearer',
                       'user': {'id': USERS[role], 'email': role + '@mock.test', 'aud': 'authenticated', 'role': 'authenticated'}})

# name: (role or None, path, viewport, theme, full_page, extra-js-to-run-before-shot)
SCENES = {
  'owner-collapsed': ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, "__COLLAPSED__"),
  'owner-menu':     ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, "document.querySelector('.user-btn').click()"),
  'owner-jump':     ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, "window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}))"),
  'owner-bell':     ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, "document.querySelector('[aria-label^=Notifications]').click()"),
  'owner-drawer-m': ('owner', '/staff/owner/overview?school=greenfield', M, 'light', False, "document.querySelector('.menu-btn').click()"),
  'policy':         ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, None),
  'shot-owner':     ('owner', '/staff/owner/overview?school=greenfield', {'width': 1280, 'height': 800}, 'light', False, None),
  'shot-bursar':    ('bursar', '/staff/bursar/debtors?school=greenfield', {'width': 1280, 'height': 800}, 'light', False, None),
  'shot-parent':    ('parent', '/parent/home?school=greenfield', M, 'light', False, None),
  'shot-parent-fees': ('parent', '/parent/fees?school=greenfield', M, 'light', False, None),
  'exam-signin':    (None, '/exam?school=greenfield', D, 'light', False, None),
  'cbt-new':        ('teacher', '/staff/teacher/cbt-exams?school=greenfield', D, 'light', False, "[...document.querySelectorAll('button')].find(b=>/New exam/.test(b.textContent)).click()"),
  'landing':        (None, '/', D, 'light', True, None),
  'landing-m':      (None, '/', M, 'light', False, None),
  'login':          (None, '/staff?school=greenfield', D, 'light', False, None),
  'login-dark':     (None, '/staff?school=greenfield', D, 'dark', False, None),
  'owner-overview': ('owner', '/staff/owner/overview?school=greenfield', D, 'light', False, None),
  'owner-overview-dark': ('owner', '/staff/owner/overview?school=greenfield', D, 'dark', False, None),
  'owner-overview-m': ('owner', '/staff/owner/overview?school=greenfield', M, 'light', False, None),
  'owner-students': ('owner', '/staff/owner/students?school=greenfield', D, 'light', False, None),
  'owner-finance':  ('owner', '/staff/owner/finance-summary?school=greenfield', D, 'light', False, None),
  'owner-fullnav':  ('owner', '/staff/owner/overview?school=greenfield', {'width': 1440, 'height': 1500}, 'light', False, None),
  'owner-debtors':  ('bursar', '/staff/bursar/debtors?school=greenfield', D, 'light', False, None),
  'bursar-overview': ('bursar', '/staff/bursar/fees-overview?school=greenfield', D, 'light', False, None),
  'bursar-pay':     ('bursar', '/staff/bursar/record-payment?school=greenfield', D, 'light', False, None),
  'teacher-scores': ('teacher', '/staff/teacher/enter-scores?school=greenfield', D, 'light', False, None),
  'teacher-classes': ('teacher', '/staff/teacher/my-classes?school=greenfield', D, 'light', False, None),
  'principal-approvals': ('principal', '/staff/principal/result-approvals?school=greenfield', D, 'light', False, None),
  'registrar-add':  ('registrar', '/staff/registrar/add-student?school=greenfield', D, 'light', False, None),
  'admissions':     ('registrar', '/staff/registrar/admissions?school=greenfield', D, 'light', False, None),
  'attendance':     ('teacher', '/staff/teacher/attendance?school=greenfield', D, 'light', False, None),
  'notices':        ('principal', '/staff/principal/notices?school=greenfield', D, 'light', False, None),
  'reports':        ('owner', '/staff/owner/reports?school=greenfield', D, 'light', False, None),
  'modules':        ('owner', '/staff/owner/modules?school=greenfield', D, 'light', False, None),
  'settings':       ('owner', '/staff/owner/school-settings?school=greenfield', D, 'light', False, None),
  'staff-roles':    ('owner', '/staff/owner/staff-and-roles?school=greenfield', D, 'light', False, None),
  'start-term':     ('owner', '/staff/owner/start-a-new-term?school=greenfield', D, 'light', False, None),
  'storage':        ('owner', '/staff/owner/storage-and-ai?school=greenfield', D, 'light', False, None),
  'parent-home':    ('parent', '/parent/home?school=greenfield', M, 'light', False, None),
  'parent-fees':    ('parent', '/parent/fees?school=greenfield', M, 'light', False, None),
  'student-home':   ('student', '/student/home?school=greenfield', M, 'light', False, None),
  'admin-dash':     ('super', '/admin/overview', D, 'light', False, None),
  'admin-schools':  ('super', '/admin/schools', D, 'light', False, None),
  'admin-plans':    ('super', '/admin/plans-and-billing', D, 'light', False, None),
  'schoolhome':     (None, '/?school=greenfield', D, 'light', False, None),
  'schoolhome-m':   (None, '/?school=greenfield', M, 'light', False, None),
  'login-parent':   (None, '/parent?school=greenfield', D, 'light', False, None),
  'login-parent-m': (None, '/parent?school=greenfield', M, 'light', False, None),
  'login-student-m': (None, '/student?school=greenfield', M, 'light', False, None),
  'login-school-m': (None, '/staff?school=greenfield', M, 'light', False, None),
  'register':       (None, '/register', D, 'light', False, None),
  'find':           (None, '/find', D, 'light', False, None),
  'apply':          (None, '/apply?school=greenfield', D, 'light', False, None),
}

import subprocess, time, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
def up(u):
    try: urllib.request.urlopen(u, timeout=2); return True
    except Exception: return False
def ensure_servers():
    procs = []
    if not up('http://127.0.0.1:54321/rest/v1/classes'): procs.append(subprocess.Popen(['node', 'scripts/mock/server.mjs'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    if not up('http://127.0.0.1:5173/'): procs.append(subprocess.Popen(['npx', 'vite', '--port', '5173', '--host', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(60):
        if up('http://127.0.0.1:5173/') and up('http://127.0.0.1:54321/rest/v1/classes'): break
        time.sleep(0.5)
    return procs

def main():
    procs = ensure_servers()
    try: run()
    finally:
        for pr in procs: pr.terminate()

def run():
    out = sys.argv[1]; names = sys.argv[2:] or list(SCENES)
    os.makedirs(out, exist_ok=True); log = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        for name in names:
            role, path, vp, theme, full, js = SCENES[name]
            ctx = br.new_context(viewport=vp, device_scale_factor=2 if name.startswith('shot-parent') else 1)
            init = f"localStorage.setItem('gradeva-theme','{theme}');" + ('' if name.startswith('policy') else "localStorage.setItem('gradeva-policy-seen','2026-12-07');")
            if js == '__COLLAPSED__': init += "localStorage.setItem('gradeva-rail','collapsed');"; js = None
            if role: init += f"localStorage.setItem('sb-localhost-auth-token', {json.dumps(session(role))});"
            ctx.add_init_script(init)
            pg = ctx.new_page(); errs = []
            pg.on('pageerror', lambda e, errs=errs: errs.append(f'pageerror: {e}'))
            pg.on('console', lambda m, errs=errs: errs.append(f'console.{m.type}: {m.text}') if m.type == 'error' else None)
            pg.goto(BASE + path, wait_until='networkidle'); pg.wait_for_timeout(1600)
            if js: pg.evaluate(js); pg.wait_for_timeout(600)
            pg.screenshot(path=f'{out}/{name}.png', full_page=full)
            log.append((name, pg.url.replace(BASE, ''), errs[:3]))
            ctx.close()
        br.close()
    for n, u, e in log: print(f'{n:22} {u[:60]:60} {("ERR " + e[0][:110]) if e else "ok"}')

main()

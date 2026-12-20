"""Offline mode in a real browser: the teacher marks a register and enters scores with the network cut, then reconnects.
Checks the writes are kept on the phone, are not sent while offline, reach the database exactly once on reconnect, and the queue empties.
Usage: python3 scripts/mock/offline.py   (starts the mock backend and the app itself)"""
import sys, os, json, datetime
from playwright.sync_api import sync_playwright
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')).read().replace('\nmain()\n', '\n')
ns = {'__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')}; exec(compile(src, 'shots.py', 'exec'), ns)
session, BASE, ensure_servers = ns['session'], ns['BASE'], ns['ensure_servers']
API = 'http://localhost:54321/rest/v1'; H = {'apikey': 'anything', 'Authorization': 'Bearer anything'}
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what); (None if ok else fails.append(what))

def queue(pg): return pg.evaluate("() => JSON.parse(localStorage.getItem('gradeva-offline-queue') || '[]')")

def main():
    procs = ensure_servers()
    try:
        with sync_playwright() as p:
            br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 390, 'height': 844})
            ctx.add_init_script(f"localStorage.setItem('gradeva-theme','light');localStorage.setItem('gradeva-policy-seen','2026-12-07');localStorage.setItem('sb-localhost-auth-token', {json.dumps(session('teacher'))});")
            pg = ctx.new_page(); sent = []
            pg.on('requestfinished', lambda r: sent.append((r.method, r.url)) if '/rest/v1/' in r.url and r.method in ('POST', 'PATCH', 'PUT') else None)  # finished = the server really answered
            today = datetime.date.today().isoformat()

            # ---- attendance
            pg.goto(BASE + '/staff/teacher/attendance?school=greenfield', wait_until='networkidle')
            pg.locator('select[aria-label=Class]').select_option(label='Primary 4'); pg.wait_for_selector('text=Mark everyone present')
            pupils = pg.locator('tbody tr').count()
            pg.get_by_text('Mark everyone present').click()
            first = pg.locator('tbody tr').first; name = first.locator('strong').inner_text()
            first.get_by_role('button', name='Absent').click()
            before = len(sent); ctx.set_offline(True); pg.wait_for_timeout(300)
            pg.get_by_role('button', name='Save register').click(); pg.wait_for_timeout(800)
            check('Saved on this phone' in pg.inner_text('body'), 'offline: teacher is told it was saved on the phone')
            q = queue(pg); check(len(q) == 1 and q[0]['table'] == 'attendance' and len(q[0]['rows']) == pupils, f'offline: one queued write holding all {pupils} marks')
            check(any(r['status'] == 'absent' for r in q[0]['rows']) if q else False, 'offline: the absent mark is in the queue')
            check(len([x for x in sent[before:] if 'attendance' in x[1]]) == 0, 'offline: nothing reached the server while the network was cut')
            pg.screenshot(path='/tmp/offline-queued.png')
            # a second save while still offline must not double the work
            pg.get_by_role('button', name='Save register').click(); pg.wait_for_timeout(500)
            check(len(queue(pg)) == 2, 'offline: saving again queues a second write (they are sent in order, the last one wins)')
            ctx.set_offline(False)
            pg.wait_for_function("() => JSON.parse(localStorage.getItem('gradeva-offline-queue') || '[]').length === 0", timeout=15000)
            check(True, 'online: the queue emptied by itself')
            pg.wait_for_timeout(500)
            rows = ctx.request.get(f"{API}/attendance?select=student_id,status,day,class_id&day=eq.{today}", headers=H).json()
            mine = [r for r in rows if r['class_id'] == (queue and q[0]['rows'][0]['class_id'])]
            ids = [r['student_id'] for r in mine]
            check(len(mine) == pupils and len(set(ids)) == pupils, f'online: the database holds exactly {pupils} marks for the class, none doubled (got {len(mine)}, {len(set(ids))} distinct)')
            check(sum(r['status'] == 'absent' for r in mine) >= 1, 'online: the absent mark arrived')
            pg.wait_for_timeout(300); check(pg.locator('.sync').count() == 0, 'online: the waiting-to-sync banner is gone')

            # ---- scores
            pg.goto(BASE + '/staff/teacher/enter-scores?school=greenfield', wait_until='networkidle')
            en = None
            for cls in ('Primary 4', 'Primary 5'):
                pg.locator('select[aria-label=Class]').select_option(label=cls); pg.wait_for_timeout(300)
                for idx in range(1, pg.locator('select[aria-label=Subject] option').count()):
                    pg.locator('select[aria-label=Subject]').select_option(index=idx); pg.wait_for_timeout(500)
                    if pg.locator('tbody input:not([disabled])').count() >= 2: en = pg.locator('tbody input:not([disabled])'); break
                if en is not None: break
            if en is not None:
                en.nth(0).fill('30'); en.nth(1).fill('55')
                ctx.set_offline(True); pg.wait_for_timeout(300)
                pg.get_by_role('button', name='Save draft').click(); pg.wait_for_timeout(800)
                q = queue(pg); check(len(q) == 1 and q[0]['table'] == 'scores', 'offline: scores queued on the phone')
                check(any(r.get('ca') == 30 and r.get('exam') == 55 for r in q[0]['rows']) if q else False, 'offline: the typed scores (30 and 55) are in the queue')
                ctx.set_offline(False)
                pg.wait_for_function("() => JSON.parse(localStorage.getItem('gradeva-offline-queue') || '[]').length === 0", timeout=15000)
                check(True, 'online: scores queue emptied by itself')
                pg.wait_for_timeout(500); sc = ctx.request.get(f"{API}/scores?select=ca,exam,status&ca=eq.30&exam=eq.55", headers=H).json()
                check(len(sc) >= 1, 'online: the 30 / 55 score is now in the database')
            else:
                print('SKIP scores: no unlocked inputs in this class/subject in the mock data')
            br.close()
    finally:
        for pr in procs: pr.terminate()
    print(f"\n{len(fails)} failed"); sys.exit(1 if fails else 0)
main()

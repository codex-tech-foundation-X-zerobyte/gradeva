"""Check that ANY school brand colour gives a usable primary button and readable links, in light and dark.
Usage: python3 scripts/mock/brands.py <outdir> [#hex ...]
Swaps the brand colour in the mock's get_school_public answer, loads a real screen, and measures the colours the browser
actually painted: button against its text (needs 4.5 to 1), button against the page (needs 3 to 1), link text against the page (4.5).
Add 'old' as an argument to also measure the behaviour before actionColours (the raw brand colour used as the button).
"""
import sys, os, json
from playwright.sync_api import sync_playwright
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')).read().replace('\nmain()\n', '\n')
ns = {'__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots.py')}; exec(compile(src, 'shots.py', 'exec'), ns)
session, BASE, ensure_servers = ns['session'], ns['BASE'], ns['ensure_servers']

MEASURE = """() => {
  const c = document.createElement('canvas').getContext('2d');
  const rgb = (v) => { c.clearRect(0,0,1,1); c.fillStyle = '#000'; c.fillStyle = v; c.fillRect(0,0,1,1); const d = c.getImageData(0,0,1,1).data; return [d[0], d[1], d[2]]; };
  const lum = (a) => { const [r,g,b] = a.map(x => x/255).map(x => x <= 0.03928 ? x/12.92 : ((x+0.055)/1.055)**2.4); return 0.2126*r + 0.7152*g + 0.0722*b; };
  const cr = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
  const btn = document.querySelector('.btn.primary'); const probe = document.createElement('a'); probe.href = '#'; probe.textContent = 'x'; document.querySelector('.page, main, body').appendChild(probe); const link = probe;
  const page = rgb(getComputedStyle(document.querySelector('.card, .panel') || document.body).backgroundColor);
  const out = { page };
  if (btn) { const s = getComputedStyle(btn); out.button = rgb(s.backgroundColor); out.buttonText = rgb(s.color); out.btnVsText = cr(out.button, out.buttonText); out.btnVsPage = cr(out.button, page); }
  if (link) { const s = getComputedStyle(link); out.link = rgb(s.color); out.linkVsPage = cr(out.link, page); }
  return out; }"""

def main():
    out = sys.argv[1]; args = sys.argv[2:]; old = 'old' in args
    brands = [a for a in args if a.startswith('#')] or ['#1E3A8A', '#FFF3B0', '#F5F5F5', '#A8E6CF', '#F2B705', '#0A0A30', '#000000']
    os.makedirs(out, exist_ok=True); procs = ensure_servers(); bad = 0
    try:
        with sync_playwright() as p:
            br = p.chromium.launch()
            print(f"{'brand':9} {'theme':5} {'mode':4} {'button/text':>12} {'button/page':>12} {'link/page':>10}")
            for brand in brands:
                for theme in ('light', 'dark'):
                    for mode in (['new', 'old'] if old else ['new']):
                        ctx = br.new_context(viewport={'width': 1280, 'height': 800})
                        ctx.add_init_script(f"localStorage.setItem('gradeva-theme','{theme}');localStorage.setItem('gradeva-policy-seen','2026-12-07');localStorage.setItem('sb-localhost-auth-token', {json.dumps(session('owner'))});")
                        pg = ctx.new_page()
                        def make(b):
                            def fix(route, request):
                                r = route.fetch(); rows = r.json()
                                for x in rows: x['brand_primary'] = b
                                route.fulfill(response=r, body=json.dumps(rows))
                            return fix
                        pg.route('**/rpc/get_school_public*', make(brand))
                        pg.goto(BASE + '/staff/owner/add-student?school=greenfield', wait_until='networkidle'); pg.wait_for_timeout(500)
                        if mode == 'old':  # what the page did before: the raw brand colour as the action colour
                            pg.evaluate("(b) => { const s = document.documentElement.style; s.setProperty('--school-action', b); s.setProperty('--school-action-dark', `color-mix(in oklab, ${b} 72%, #fff)`); }", brand); pg.wait_for_timeout(100)
                        m = pg.evaluate(MEASURE)
                        ok = m.get('btnVsText', 0) >= 4.5 and m.get('btnVsPage', 0) >= 3 and m.get('linkVsPage', 0) >= 4.5
                        if mode == 'new' and not ok: bad += 1
                        f = lambda k: f"{m[k]:.1f}" if k in m else '-'
                        print(f"{brand:9} {theme:5} {mode:4} {f('btnVsText'):>12} {f('btnVsPage'):>12} {f('linkVsPage'):>10}  {'ok' if ok else 'LOW'}")
                        if mode == 'new': pg.screenshot(path=f"{out}/brand_{brand[1:]}_{theme}.png", clip={'x': 0, 'y': 0, 'width': 1280, 'height': 520})
                        ctx.close()
    finally:
        for pr in procs: pr.terminate()
    print(f"\n{bad} brand/theme combinations below the bar with the fix applied")
    sys.exit(1 if bad else 0)

main()

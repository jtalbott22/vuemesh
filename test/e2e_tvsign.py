# /tv on a digital sign (Rise Vision and the like): the page framed by another site's page, with
# nobody there to click. Framed, it's a sign by itself (?kiosk=1 makes one in a tab, ?kiosk=0 not):
# no buttons, forms or pointer. /tv?e=<a studio's code> shows that studio's program once the studio
# accepts it, its sound on where the player allows; /tv with no code shows the sign's own room, its
# code and QR, and whoever joins it shows there; /tv?e=<that code> after a reload is the same room;
# another TV's code says so. A tab at /tv is as it was. Out of sight (the player has moved on), a
# sign lets everything go after 3 s, and picks up again once it's shown. A lookup that fails
# (no network yet) keeps the sign's code: only one the server says is gone is made again.
# Run: node dev/server.mjs &  then  python3 test/e2e_tvsign.py
import os, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8790')
ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
        # (the player's page here is made up by the test, which Chrome counts as on the internet: let it frame this computer)
        '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessForNavigations,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests']
# (another site: the signage player's page. 127.0.0.1 is another site from localhost, and Chrome
# won't let a page on the internet frame this computer's server)
SIGN = BASE.replace('localhost', '127.0.0.1') + '/__sign/'
def step(m): print('ok  ' + m, flush=True)

def wait(target, js, what, secs=30):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = target.evaluate(js)
        except Exception:
            v = None
        if v:
            return v
        target.page.wait_for_timeout(250) if hasattr(target, 'page') else target.wait_for_timeout(250)
    raise AssertionError(f'timed out: {what}')

def sign(ctx, path, style=''):
    """A page on another site with /tv in a frame, as a signage player shows it."""
    page = ctx.new_page()
    page.route(SIGN + '**', lambda r: r.fulfill(content_type='text/html', body=f'<!doctype html><body style="margin:0"><iframe src="{BASE}{path}" style="width:1280px;height:720px;border:0;{style}" allow="autoplay; fullscreen"></iframe>'))
    page.goto(SIGN)
    end = time.time() + 15
    while time.time() < end:
        fr = next((f for f in page.frames if f.url.startswith(BASE)), None)
        if fr:
            fr.wait_for_load_state()
            return page, fr
        page.wait_for_timeout(200)  # (not time.sleep: Playwright only hears of new frames while it's called)
    raise AssertionError('no frame: ' + repr([f.url for f in page.frames]))

def frame_style(page, css):
    """The player hiding the frame, or showing it again (as when it moves on to the next page)."""
    page.evaluate("(css) => document.querySelector('iframe').style.cssText += css", css)

# (the join QR drawn: some of its middle is dark)
QR_DRAWN = """(() => { const c = document.querySelector('#lQr'); if (!c.width) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 64) dark++; return dark > 500; })()"""

VISIBLE = """(s) => { const el = document.querySelector(s); return !!el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; }"""

with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    errors = []

    # a studio with a camera
    hx = b.new_context(viewport={'width': 1440, 'height': 900})
    host = hx.new_page(); host.on('pageerror', lambda e: errors.append(f'studio: {e}')); host.on('dialog', lambda d: d.accept())
    host.goto(BASE + '/')
    ev = host.evaluate("""async () => (await fetch('/api/events', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({title:'Sign show'})})).json()""")
    host.goto(f"{BASE}/studio?e={ev['id']}#k={ev['hostKey']}")
    host.wait_for_function("document.querySelector('#presence').textContent.includes('recording')", timeout=60000)
    cam = b.new_context(permissions=['camera', 'microphone']).new_page(); cam.on('pageerror', lambda e: errors.append(f'cam: {e}'))
    cam.goto(f"{BASE}/cam?e={ev['id']}"); cam.fill('#name', 'Ana'); cam.check('#agreeGuest'); cam.click('#joinForm button[type=submit]')
    host.wait_for_function("document.querySelectorAll('.tile[data-peer] video').length >= 1", timeout=120000)
    step('a studio with a camera')

    # 1. a sign showing the studio's program
    sx = b.new_context(viewport={'width': 1280, 'height': 720})
    page, tv = sign(sx, f"/tv?e={ev['id']}")
    page.on('pageerror', lambda e: errors.append(f'sign: {e}'))
    k = wait(tv, "window.vmTvKiosk?.()", 'the sign page')
    assert k['kiosk'] and k['framed'] and k['sound'] == '1', k
    tv.wait_for_function("document.querySelector('#waitSay').textContent.includes('accept')", timeout=30000)
    assert not tv.evaluate(VISIBLE, '#leaveBtn'), 'Another event shows on a sign'
    host.wait_for_function("!!document.querySelector('[data-tv-accept]')", timeout=20000)
    host.click('[data-tv-accept]')
    wait(tv, "(() => { const v = document.querySelector('#out'); return !v.hidden && v.videoWidth > 0; })()", 'the program on the sign', 30)
    shown = tv.evaluate(f"""({{ ctl: ({VISIBLE})('#progCtl'), modes: ({VISIBLE})('#modes'), cursor: getComputedStyle(document.querySelector('#out')).cursor, sound: window.vmTvSound() }})""")
    assert not shown['ctl'] and not shown['modes'] and shown['cursor'] == 'none', shown
    wait(tv, "window.vmTvSound().on", 'the program sound on by itself', 15)
    step("framed on another site's page, /tv?e=<studio> is a sign: after Accept, the program with its sound, no buttons, no pointer")

    page.close()
    page, tv = sign(sx, f"/tv?e={ev['id']}")
    wait(tv, "(() => { const v = document.querySelector('#out'); return !v.hidden && v.videoWidth > 0; })()", 'the program after the player reloads', 40)
    step('the player reloading: straight back to the program, no second Accept')

    frame_style(page, 'display:none')
    wait(tv, "window.vmTvAway().away && !window.vmTvLinked() && !document.querySelector('#out').srcObject && !window.vmTvSound().track", 'the sign letting go out of sight', 15)
    host.wait_for_function("!document.querySelector('[data-tv-accept]')", timeout=5000)
    frame_style(page, 'display:block')
    wait(tv, "(() => { const v = document.querySelector('#out'); return !window.vmTvAway().away && !v.hidden && v.videoWidth > 0; })()", 'the program back once shown', 40)
    step('the player hiding the frame (moved on): after 3 s the program link, picture and sound let go; shown again, straight back to the program, no Accept')

    frame_style(page, 'position:fixed;left:-5000px')
    wait(tv, "window.vmTvAway().away", 'away off screen', 15)
    frame_style(page, 'left:0')
    wait(tv, "(() => { const v = document.querySelector('#out'); return !window.vmTvAway().away && v.videoWidth > 0; })()", 'back on screen', 40)
    step('moved off screen and back: the same')
    sx.close()

    # 2. a sign with no code: its own room
    rx = b.new_context(viewport={'width': 1280, 'height': 720})
    page, tv = sign(rx, '/tv')
    room = wait(tv, "window.vmTvDirect?.().listening && window.vmTvDirect().code", "the sign's own room", 30)
    land = tv.evaluate(f"""({{ form: ({VISIBLE})('#joinForm'), code: ({VISIBLE})('#lCode'), qr: ({VISIBLE})('#lQr'), fresh: ({VISIBLE})('#lNew') }})""")
    assert not land['form'] and land['code'] and land['qr'] and not land['fresh'], land
    step(f"framed /tv with no code: the sign's own room ({room}), its code and QR, and no studio code to type")

    page2, tv = sign(rx, f'/tv?e={room}')
    again = wait(tv, "window.vmTvDirect?.().listening && window.vmTvDirect().code", 'the room from its code', 30)
    assert again == room, (again, room)
    page.close()
    phx = b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera', 'microphone'])
    ph = phx.new_page(); ph.on('pageerror', lambda e: errors.append(f'phone: {e}'))
    ph.goto(f'{BASE}/cam?e={room}'); ph.fill('#name', 'Bo')
    if ph.locator('#agreeGuest').count():
        ph.check('#agreeGuest')
    ph.click('#joinForm button[type=submit]')
    wait(tv, "window.vmTvDirect().tiles.some((t) => t.name === 'Bo' && t.playing)", "Bo's camera on the sign", 40)
    assert not tv.evaluate(VISIBLE, '.dctl'), 'buttons over the tiles on a sign'
    step(f'/tv?e={room} on the same sign is its room: a phone that joins with the code shows, with no buttons')

    frame_style(page2, 'display:none')
    wait(tv, "window.vmTvAway().away && !window.vmTvDirect().listening && !window.vmTvDirect().tiles.length", 'the room let go out of sight', 15)
    frame_style(page2, 'display:block')
    wait(tv, "!window.vmTvAway().away && window.vmTvDirect().listening && window.vmTvDirect().code === '" + room + "'", 'the room back once shown', 30)
    assert wait(tv, QR_DRAWN, 'the QR drawn again', 10)
    wait(tv, "window.vmTvDirect().tiles.some((t) => t.name === 'Bo' && t.playing)", 'Bo back on the sign', 60)
    step('the room out of sight: everyone let go, the room closed; shown again, the same code and its QR, and Bo’s phone back by itself')

    pre, tvp = sign(rx, '/tv', 'display:none')
    a = wait(tvp, "window.vmTvAway?.()", 'a sign loaded out of sight', 15)
    tvp.page.wait_for_timeout(2500)
    assert tvp.evaluate("window.vmTvAway().away && !window.vmTvDirect?.()?.listening"), tvp.evaluate("[window.vmTvAway(), window.vmTvDirect?.()]")
    pre.close()
    step('a sign the player loads early, out of sight, starts nothing (the one in front keeps the room)')
    assert tv.evaluate("window.vmTvDirect().listening")

    # the internet not up yet as the sign starts: the code stays, it's not a new one
    blocked = f'**/events/{room}'
    rx.route(blocked, lambda r: r.abort())
    pg, tvb = sign(rx, '/tv')
    wait(tvb, "/Couldn.t get a code/.test(document.querySelector('#lSay').textContent)", 'the lookup failing said so', 20)
    rx.unroute(blocked)
    same = wait(tvb, "window.vmTvDirect?.().listening && window.vmTvDirect().code", 'the room once the lookup works', 40)
    assert same == room, (same, room)
    pg.close()
    step(f'the lookup failing (no network yet): no new code; it tries again and keeps {room}')

    # 3. another TV's code
    ox = b.new_context(viewport={'width': 1280, 'height': 720})
    page, tv = sign(ox, f'/tv?e={room}')
    wait(tv, "/another TV/.test(document.querySelector('#kioskErr').textContent)", "another TV's code said so", 20)
    assert tv.evaluate(VISIBLE, '#kioskErr')
    step("another sign given that room's code says it's another TV's, and shows its own")

    # 4. tabs: a plain /tv isn't a sign; ?kiosk=1 is
    t = ox.new_page(); t.goto(f'{BASE}/tv')
    assert not wait(t, "window.vmTvKiosk?.() || null", 'tab')['kiosk']
    assert t.evaluate(VISIBLE, '#joinForm')
    t.goto(f'{BASE}/tv?kiosk=1')
    assert wait(t, "window.vmTvKiosk?.() || null", 'kiosk tab')['kiosk']
    step('a tab at /tv is as it was; ?kiosk=1 makes one a sign')

    assert not errors, errors
    b.close()
print('ALL OK')

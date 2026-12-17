# A sign gets the relay with its own code and key (vm.js relayAsHost, core.mjs /ice): a signage
# player's frame hides that the page is this site's, so the API turns down a plain ask, and a TV with
# no relay can't reach a screen on another network. Here the API (stood in for) answers only an ask
# with the TV's code and host key, as the live one does from such a frame. Checks: the TV's own room
# asks with its code and key and has the relay before it listens; a page with no key that's turned
# down asks again by itself (and a password then goes into its next connection).
# Run: node dev/server.mjs &  then  python3 test/e2e_tvrelay.py
import os, json, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8790')
ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox']
def step(m): print('ok  ' + m, flush=True)

CONFIG = "window.VM_CONFIG = { api: '/api', ws: '%s', iceServers: [{ urls: 'stun:stun.example:3478' }], turn: true };"
CREDS = {'iceServers': [{'urls': ['turn:relay.example:3478?transport=udp'], 'username': '9999999999:abc', 'credential': 'x'}], 'ttl': 86400}
HAS_RELAY = "async () => (await import('/js/vm.js')).ICE.some((s) => String(s.urls).includes('relay.example'))"

def wait(page, js, what, secs=30):
    end = time.time() + secs
    while time.time() < end:
        if page.evaluate(js):
            return
        time.sleep(0.3)
    raise AssertionError('timed out waiting for ' + what)

with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    asks, give_all = [], {'on': False}

    def ice(route, req):
        k = req.headers.get('x-host-key')
        asks.append({'url': req.url, 'key': k})
        ok = give_all['on'] or ('e=' in req.url and k)
        route.fulfill(status=200, content_type='application/json', body=json.dumps(CREDS if ok else {'iceServers': [], 'ttl': 0, 'why': 'only for this site'}))

    def setup(ctx):
        ws = BASE.replace('http', 'ws', 1) + '/ws'
        ctx.route('**/config.js', lambda r, q: r.fulfill(status=200, content_type='application/javascript', body=CONFIG % ws))
        ctx.route('**/api/ice*', ice)

    # the TV's own room: asks with its code and key, and has the relay
    tvx = b.new_context(viewport={'width': 1280, 'height': 720})
    setup(tvx)
    tv = tvx.new_page()
    errors = []
    tv.on('pageerror', lambda e: errors.append(str(e)))
    tv.goto(f'{BASE}/tv?kiosk=1&away=0')
    wait(tv, "() => !!window.vmTvDirect?.().code", "the TV's own code", 30)
    code = tv.evaluate("window.vmTvDirect().code")
    wait(tv, HAS_RELAY, 'the relay on the TV', 10)
    keyed = [a for a in asks if a['key']]
    assert keyed and f'e={code}' in keyed[0]['url'], asks
    step(f"the TV's own room asks with its code ({code}) and host key, and has the relay")

    # a page with no key, turned down: asks again by itself, and gets it once it's given
    asks.clear()
    shx = b.new_context()
    setup(shx)
    sh = shx.new_page()
    sh.on('pageerror', lambda e: errors.append(str(e)))
    sh.goto(f'{BASE}/share')
    wait(sh, "() => true", 'the page', 5)
    time.sleep(3)
    assert len(asks) == 1 and not asks[0]['key'], asks
    assert not sh.evaluate(HAS_RELAY)
    give_all['on'] = True
    wait(sh, HAS_RELAY, 'the relay after asking again', 25)
    assert len(asks) == 2, asks
    step('a page turned down asks again by itself (15 s later), and has the relay then')

    assert not errors, errors
    b.close()

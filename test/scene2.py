import asyncio, subprocess, sys
from playwright.async_api import async_playwright
W,H = (int(x) for x in (sys.argv[1] if len(sys.argv)>1 else '960x540').split('x'))
PRE = sys.argv[2] if len(sys.argv)>2 else 'w'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-proxy-server'])
        a = await b.new_page(viewport={'width':W,'height':H}, has_touch=(W<600), is_mobile=(W<600))
        a.set_default_timeout(90000)
        a.on('pageerror', lambda e: print('ERR',e))
        a.on('console', lambda m: print('C',m.text[:300]) if m.type=='error' else None)
        await a.goto('http://localhost:3000/?q=low', wait_until='commit'); await a.wait_for_selector('#createBtn')
        await a.wait_for_timeout(500)
        await a.fill('#name','승호'); await a.click('#createBtn'); await a.wait_for_selector('#hud:not(.hidden)')
        code = await a.inner_text('#roomCode b')
        bot = subprocess.Popen(['node','test/bot.js',code], stdin=subprocess.PIPE, text=True)
        def cmd(x): bot.stdin.write(x+'\n'); bot.stdin.flush()
        async def shot(n, wait):
            await a.wait_for_timeout(wait); await a.screenshot(path=f'/tmp/{PRE}_{n}.png'); print('shot',n, flush=True)
        await a.wait_for_timeout(1500)
        await a.evaluate("document.querySelector('#startBtn').click()")
        await shot('1dealing', 2500)
        await shot('2dealt', 9000)
        await a.dispatch_event('#peekBtn','pointerdown'); await shot('3selfpeek', 7000); await a.dispatch_event('#peekBtn','pointerup')
        cmd('g peek'); await shot('4botpeek', 6000); cmd('goff peek')
        # gaze at bot stack via mouse
        xy = await a.evaluate("(()=>{const w=__world; const sv=w.seats.find(s=>s.char&&!s.isSelf); const v=sv.stackWorld(); v.y+=0.06; v.project(w.camera); return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight]})()")
        await a.mouse.move(xy[0], xy[1]); await shot('5gaze', 2000)
        async def advance(n=1):
            for _ in range(n):
                st = await a.evaluate("[__world.state.you, __world.state.toAct, __world.state.stage]")
                print('state', st, flush=True)
                if st[1]==st[0]: await a.evaluate("document.querySelector('#callBtn').click()")
                else: cmd('a call')
                await a.wait_for_timeout(2500)
        await advance(1); await a.wait_for_timeout(1500); await advance(1)
        await shot('6flop_a', 300); await shot('6flop_b', 2500); await shot('6flop_c', 3000); await shot('6flop_d', 6000)
        await advance(2); await shot('7turn', 8000)
        await advance(2); await a.wait_for_timeout(6000); await advance(2); await shot('8show_a', 2500); await shot('8show_b', 5000); await shot('8show_c', 6000)
        bot.kill(); await b.close()
asyncio.run(main())

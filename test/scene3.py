import asyncio, subprocess, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-proxy-server'])
        a = await b.new_page(viewport={'width':960,'height':540})
        a.set_default_timeout(90000)
        a.on('pageerror', lambda e: print('ERR',e))
        a.on('console', lambda m: print('C',m.text[:300]) if m.type=='error' else None)
        await a.goto('http://localhost:3000/?q=low', wait_until='commit'); await a.wait_for_selector('#createBtn')
        await a.wait_for_timeout(1000)
        await a.fill('#name','승호'); await a.click('#createBtn'); await a.wait_for_selector('#hud:not(.hidden)')
        code = await a.inner_text('#roomCode b')
        bots=[]
        for k in range(3):
            bt = subprocess.Popen(['node','test/bot.js',code], stdin=subprocess.PIPE, text=True); bots.append(bt)
            await a.wait_for_timeout(700)
        async def shot(n, wait):
            await a.wait_for_timeout(wait); await a.screenshot(path=f'/tmp/t_{n}.png'); print('shot',n, flush=True)
        await a.wait_for_timeout(1500)
        await a.evaluate("document.querySelector('#startBtn').click()")
        await shot('1dealt', 12000)
        # top-down overview
        await a.evaluate("""(()=>{const w=__world;const cam=w.camera;w._saveParent=cam.parent;w.scene.attach(cam);cam.position.set(0,3.6,2.6);cam.lookAt(0,0.7,0);cam.fov=50;cam.updateProjectionMatrix();w.orbit=false;w.baseFov=50;})()""")
        await shot('2overview', 2500)
        await a.evaluate("""(()=>{const w=__world;const cam=w.camera;cam.position.set(1.6,1.35,1.9);cam.lookAt(0.9,0.75,0.9);})()""")
        await shot('3closeup', 2500)
        await b.close()
        for bt in bots: bt.kill()
asyncio.run(main())

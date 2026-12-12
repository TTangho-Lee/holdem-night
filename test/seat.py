import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-proxy-server'])
        a = await (await b.new_context(viewport={'width':960,'height':540})).new_page()
        m = await (await b.new_context(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True)).new_page()
        for pg in (a, m):
            pg.set_default_timeout(90000)
            pg.on('pageerror', lambda e: print('ERR', e)); pg.on('console', lambda x: print('C', x.text[:200]) if x.type=='error' else None)
        await a.goto('http://localhost:3000/?q=low', wait_until='commit'); await a.wait_for_selector('#createBtn'); await a.wait_for_timeout(1000)
        await a.click('#createBtn'); await a.wait_for_selector('#hud:not(.hidden)'); await a.wait_for_timeout(4000)
        print('url', a.url)
        await a.screenshot(path='/tmp/s_1spec.png')
        await a.evaluate("document.querySelectorAll('#seatLayer .seat')[4].click()")
        await a.wait_for_timeout(800); await a.screenshot(path='/tmp/s_2modal.png')
        await a.fill('#name', '승호'); await a.click('#sitGo'); await a.wait_for_timeout(5000)
        await a.screenshot(path='/tmp/s_3seated.png')
        await m.goto(a.url, wait_until='commit'); await m.wait_for_selector('#hud:not(.hidden)'); await m.wait_for_timeout(5000)
        await m.screenshot(path='/tmp/s_4mobile_spec.png')
        await m.evaluate("document.querySelectorAll('#seatLayer .seat')[1].click()")
        await m.fill('#name', '민수'); await m.evaluate("document.querySelector('#sitGo').click()"); await m.wait_for_timeout(5000)
        await m.screenshot(path='/tmp/s_5mobile_seated.png')
        print(await a.evaluate("JSON.stringify(__world.state.seats.map(s=>s&&s.name))"))
        await b.close()
asyncio.run(main())

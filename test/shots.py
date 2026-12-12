import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-proxy-server'])
        pages=[]; errs=[]
        for i,(w,h) in enumerate([(960,540),(390,844),(960,540)]):
            ctx = await b.new_context(viewport={'width':w,'height':h})
            pg = await ctx.new_page()
            pg.on('console', lambda m, i=i: errs.append(f'[{i}] {m.type}: {m.text}') if m.type in ('error','warning') else None)
            pg.on('pageerror', lambda e, i=i: errs.append(f'[{i}] PAGEERR {e}'))
            await pg.goto('http://localhost:3000/?q=low', wait_until='commit'); await pg.wait_for_selector('#createBtn')
            pg.set_default_timeout(60000)
            pages.append(pg)
        a,bb,c = pages
        await a.fill('#name','승호'); await a.click('#createBtn')
        await a.wait_for_selector('#hud:not(.hidden)')
        code = await a.inner_text('#roomCode b')
        for pg,n in [(bb,'민수'),(c,'지영')]:
            await pg.click('[data-tab=join]'); await pg.fill('#code',code); await pg.fill('#name',n); await pg.click('#joinBtn')
            await pg.wait_for_selector('#hud:not(.hidden)')
        await a.wait_for_timeout(1000)
        await a.screenshot(path='/tmp/s0_lobby.png')
        await a.click('#startBtn')
        await a.wait_for_timeout(6000)
        await a.screenshot(path='/tmp/s1_dealt.png')
        await bb.screenshot(path='/tmp/s1_mobile.png')
        # peek on page a, others watch
        await a.dispatch_event('#peekBtn','pointerdown')
        await a.wait_for_timeout(1200)
        await a.screenshot(path='/tmp/s2_selfpeek.png')
        await c.screenshot(path='/tmp/s2_otherview.png')
        await a.dispatch_event('#peekBtn','pointerup')
        # whoever's turn: act raise/call around
        for step in range(12):
            for pg in pages:
                vis = await pg.is_visible('#actions')
                if vis:
                    t = await pg.inner_text('#callBtn')
                    if step==0:
                        await pg.evaluate("document.querySelector('#raiseBtn').click();document.querySelector('[data-p=pot]').click();document.querySelector('#raiseGo').click()")
                    else:
                        await pg.evaluate("document.querySelector('#callBtn').click()")
                    await pg.wait_for_timeout(2500)
                    if step==0:
                        for q,nm in zip(pages,'abc'):
                            await q.screenshot(path=f'/tmp/s3_raise_{nm}.png')
                    break
            await a.wait_for_timeout(1500)
        await a.wait_for_timeout(1500)
        await a.screenshot(path='/tmp/s4_end.png')
        await c.screenshot(path='/tmp/s4_end_c.png')
        st = await a.evaluate('1')
        print('\n'.join(errs[:30]))
        await b.close()
asyncio.run(main())

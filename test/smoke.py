import asyncio
from playwright.async_api import async_playwright
import os
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); STUB=open(os.path.join(HERE,'stub.js')).read()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':1000})
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        async def handle(route):
            u=route.request.url
            if u.endswith('/js/firebase.js'): return await route.fulfill(body=STUB,content_type='application/javascript')
            if u.startswith('http://app/'):
                f=ROOT+'/'+u[len('http://app/'):].split('?')[0]
                ct='text/html' if f.endswith('.html') else 'text/css' if f.endswith('.css') else 'application/json' if f.endswith('.json') else 'application/javascript'
                return await route.fulfill(body=open(f,'rb').read(),content_type=ct)
            await route.abort()
        await pg.route('**/*',handle)
        await pg.goto('http://app/index.html#/beheer'); await pg.wait_for_timeout(500)
        await pg.click('#imp'); await pg.wait_for_timeout(700)
        await pg.fill('#ey','2027'); await pg.click('#esave'); await pg.wait_for_timeout(400)
        await pg.click('#impM'); await pg.wait_for_timeout(500)
        await pg.evaluate("location.hash='#/matrix/2026'"); await pg.wait_for_timeout(600)
        print('OV', (await pg.inner_text('main'))[:900].replace('\n',' | '))
        await pg.screenshot(path='/tmp/matrix.png',full_page=True)
        await pg.evaluate("location.hash='#/ronde/2026/r01'"); await pg.wait_for_timeout(600)
        await pg.screenshot(path='/tmp/ronde.png',full_page=False)
        # 2027: nieuwe ronde
        await pg.evaluate("location.hash='#/matrix/2027'"); await pg.wait_for_timeout(500)
        await pg.click('#newR'); await pg.wait_for_timeout(600)
        await pg.click('[data-add="0"]'); await pg.wait_for_timeout(400)
        a=pg.locator('[data-s$="|artist"]').first; await a.fill('Toto'); await a.press('Tab')
        t=pg.locator('[data-s$="|title"]').first; await t.fill('Africa'); await t.press('Tab')
        await pg.locator('[data-s$="|year"]').first.fill('1982'); await pg.keyboard.press('Tab')
        await pg.locator('select.mine').first.select_option('2'); await pg.wait_for_timeout(200)
        await pg.evaluate('document.activeElement.blur()'); await pg.wait_for_timeout(400)
        print('RONDE27', (await pg.inner_text('#re'))[:600].replace('\n',' | '))
        await pg.screenshot(path='/tmp/ronde27.png')
        print('ERRORS',errs); await b.close()
asyncio.run(main())

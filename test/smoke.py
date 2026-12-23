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
        # matrix en volgende editie staan uit (MATRIX_ON, NEXT_ON in js/app.js)
        assert await pg.locator('#impM').count()==0 and await pg.locator('nav a[href="#/matrix"]').count()==0
        assert await pg.locator('#esave').count()==0
        await pg.evaluate("location.hash='#/editie/2017'"); await pg.wait_for_timeout(600)
        assert await pg.locator('#tab tbody tr').count()==26, 'eindstand 2017'
        await pg.screenshot(path='/tmp/editie2017.png')
        await pg.evaluate("location.hash='#/archief'"); await pg.wait_for_timeout(600)
        print('HOF', (await pg.inner_text('main'))[-600:].replace('\n',' | '))
        # koppelen en hoofdnaam: niet de recentste naam, maar de gekozen naam
        W='Meezingen is belangrijker dan winnen'
        await pg.evaluate("location.hash='#/ploegen'"); await pg.wait_for_timeout(500)
        for n in ['Viking United 2',W,'Viking KIPZ KIDZ']:
            await pg.fill('#q',n); await pg.locator('#res tbody input').first.check()
        await pg.click('#link'); await pg.wait_for_timeout(600)
        print('na koppelen:', await pg.inner_text('h1'))
        await pg.select_option('#mainname',W); await pg.wait_for_timeout(600)
        assert await pg.inner_text('h1')==W, 'hoofdnaam op profiel'
        assert await pg.locator('[data-unlink]').count()==2, 'koppelingen blijven'
        await pg.evaluate("location.hash='#/ploegen'"); await pg.wait_for_timeout(500)
        await pg.fill('#q','Viking United 2'); row=await pg.inner_text('#res tbody tr'); print(row)
        assert W in row.split('ook:')[0], 'hoofdnaam in de lijst'
        await pg.screenshot(path='/tmp/ploegen.png')
        print('ERRORS',errs); await b.close()
asyncio.run(main())

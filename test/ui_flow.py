# Optional browser flow (needs: pip install playwright). Start the server first: PORT=3111 npm start
# Then: python3 test/ui_flow.py
import asyncio
from playwright.async_api import async_playwright
B='http://127.0.0.1:3111'
async def reg(br,name,email):
    ctx=await br.new_context(viewport={'width':1280,'height':800}); pg=await ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(B+'/#/register'); await pg.fill('#name',name); await pg.fill('#email',email); await pg.fill('#pw','password123'); await pg.click('button[type=submit]'); await pg.wait_for_selector('.main'); return pg,errs
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch()
        owner,e1=await reg(br,'Olive Owner','olive@x.com'); alex,e2=await reg(br,'Alex Rivera','alex@x.com')
        await owner.click('.head [data-act=upload]')
        async with owner.expect_file_chooser() as fc: await owner.click('#drop')
        await (await fc.value).set_files({'name':'notes.txt','mimeType':'text/plain','buffer':b'top secret notes'})
        await owner.wait_for_selector('.row'); await owner.wait_for_timeout(300); await owner.click('.row')
        await owner.fill('#shareemail','alex@x.com'); await owner.click('form[data-form=share] button'); await owner.wait_for_selector('.person .chip:has-text("Can view")')
        await owner.screenshot(path='/tmp/d-share.png')
        await alex.click('a[href="#/shared"]'); await alex.wait_for_selector('.row'); await alex.click('.row'); await alex.wait_for_selector('pre'); print('alex reads:',await alex.inner_text('pre'))
        print('alex has download btn:', await alex.locator('[data-act=download]').count())
        await alex.screenshot(path='/tmp/d-reader.png')
        # revoke
        await owner.click('[data-act=personmenu]'); await owner.click('[data-act=askremove]'); await owner.screenshot(path='/tmp/d-revoke.png'); await owner.click('[data-act=doremove]'); await owner.wait_for_selector('.toast:has-text("Access removed")')
        await alex.reload(); await alex.wait_for_selector('.state'); print('after revoke:',await alex.inner_text('.state h1'))
        await owner.click('a:has-text("Activity")'); await owner.wait_for_selector('.ev'); await owner.screenshot(path='/tmp/d-activity.png'); print((await owner.inner_text('.main'))[:400]); print(e1,e2)
        await br.close()
asyncio.run(main())

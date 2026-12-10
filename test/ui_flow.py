# Optional browser flow (needs: pip install playwright && playwright install chromium).
# Start the server in dev mode and keep its output in a log (the dev mailer prints one-time codes there):
#   PORT=3111 DATA_DIR=/tmp/tv-ui npm start > /tmp/tv-ui.log 2>&1 &
# Then: TV_LOG=/tmp/tv-ui.log python3 test/ui_flow.py
import asyncio, os, re, tempfile
from playwright.async_api import async_playwright
B = os.environ.get('TV_BASE', 'http://127.0.0.1:3111'); LOG = os.environ.get('TV_LOG', '/tmp/tv-ui.log'); PW = 'Correct-Horse-9'
def code_for(email): return re.findall(r'code for ' + re.escape(email) + r': (\d{6})', open(LOG).read())[-1]
def make_pdf(path):
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path)
    for i in range(3): c.drawString(72, 750, f'Confidential page {i + 1}'); c.showPage()
    c.save()
async def signup(br, name, email):
    ctx = await br.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(B + '/#/register'); await pg.fill('#name', name); await pg.fill('#email', email); await pg.fill('#pw', PW); await pg.fill('#pw2', PW)
    await pg.click('button[type=submit]'); await pg.wait_for_selector('.otp-d'); await pg.keyboard.type(code_for(email)); await pg.wait_for_selector('.main'); return pg, errs
async def main():
    tmp = tempfile.mkdtemp(); pdf = os.path.join(tmp, 'report.pdf'); make_pdf(pdf)
    html = os.path.join(tmp, 'index.html'); open(html, 'w').write('<h1>hi</h1><script>alert(1)</script>')
    async with async_playwright() as p:
        br = await p.chromium.launch()
        owner, e1 = await signup(br, 'Olive Owner', 'olive@x.com'); alex, e2 = await signup(br, 'Alex Rivera', 'alex@x.com')
        for f in (pdf, html):
            await owner.click('.head [data-act=upload]')
            async with owner.expect_file_chooser() as fc: await owner.click('#drop')
            await (await fc.value).set_files(f); await owner.wait_for_timeout(900)
        for name in ('report.pdf', 'index.html'):
            await owner.goto(B + '/#/files'); await owner.click(f'.row:has-text("{name}")'); await owner.fill('#shareemail', 'alex@x.com')
            await owner.click('form[data-form=share] button'); await owner.wait_for_selector('.person .chip:has-text("Can view")')
        await alex.goto(B + '/#/shared'); await alex.wait_for_selector('.row')
        await alex.click('.row:has-text("report.pdf")'); await alex.wait_for_selector('.pg canvas'); print('PDF pages drawn for view-only user:', await alex.locator('.pg canvas').count())
        print('view-only banner:', await alex.inner_text('.banner')); print('download buttons for view-only user:', await alex.locator('[data-act=download]').count()); pdf_url = alex.url
        await alex.go_back(); await alex.click('.row:has-text("index.html")'); await alex.wait_for_selector('.ln'); print('HTML shown as source, not run:', await alex.locator('.ln').first.inner_text())
        await owner.goto(B + '/#/files'); await owner.click('.row:has-text("report.pdf")')
        async with owner.expect_download() as dl: await owner.click('[data-act=download]')
        print('owner download ok:', (await dl.value).suggested_filename)
        await owner.click('[data-act=personmenu]'); await owner.click('[data-act=askremove]'); await owner.click('[data-act=doremove]'); await owner.wait_for_selector('.toast:has-text("Access removed")')
        await alex.goto(pdf_url); await alex.reload(); await alex.wait_for_selector('.state'); print('after revoke:', await alex.inner_text('.state h1'))
        print('page errors:', e1 + e2); await br.close()
asyncio.run(main())

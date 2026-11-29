import sys
from playwright.sync_api import sync_playwright
url,d=sys.argv[1:]
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':1600,'height':900}); errs=[]; answers=['','v0.40-offline']
    g.on('pageerror',lambda e:errs.append(str(e)))
    g.on('dialog',lambda x:x.accept(answers.pop(0)) if x.type=='prompt' else x.accept()); g.goto(url)
    g.click('#tprojects'); g.wait_for_selector('#pageProjects'); g.fill('#folders',d+'/Projects'); g.click('#scan'); g.wait_for_selector('#repos button.name')
    print('version',g.inner_text('#version'))
    g.click('#repos button.name'); g.wait_for_selector('.commit.wip')
    idle=lambda: g.wait_for_function('D && !D.busy')
    # stash the demo edits, then reproduce the reported error
    g.click('button:has-text("Stash all")'); g.wait_for_selector('.commit.wip',state='detached'); idle()
    g.click('nav.refs button:has-text("+ New branch")'); g.wait_for_selector('.dhead .tag:has-text("v0.40-offline")'); idle()
    g.click('.dhead button:text-is("Pull")'); g.wait_for_selector('.problem'); print('problem:',g.inner_text('.problem').replace('\n',' | '))
    g.screenshot(path='/tmp/b-problem.png')
    import subprocess; repo=g.evaluate('D.path'); sw=lambda n: subprocess.run(['git','-C',repo,'switch','-q',n],check=True)
    sw('main'); g.click('.problem button:has-text("Publish")'); g.wait_for_selector('#toast:has-text("changed in the meantime")'); idle(); print('stale fix refused, problem gone', g.locator('.problem').count()==0)
    sw('v0.40-offline'); g.evaluate('loadView()'); g.wait_for_selector('.dhead .tag:has-text("v0.40-offline")'); g.click('.dhead button:text-is("Pull")'); g.wait_for_selector('.problem')
    g.click('.problem button:has-text("Publish")'); g.wait_for_selector('#toast:has-text("Published")'); idle()
    # right-click checkout
    g.click('nav.refs .refrow:has-text("main") >> nth=0',button='right'); g.wait_for_selector('.menu'); print('menu:',g.inner_text('.menu').replace('\n',' | '))
    g.screenshot(path='/tmp/b-menu.png')
    g.click('.menu button:has-text("Checkout main")'); g.wait_for_selector('.dhead .tag:has-text("⎇ main")'); idle()
    g.keyboard.press('Escape') if g.locator('.menu').count() else None
    g.click('.commit .ref:has-text("feature/tokens")',button='right'); g.click('.menu button:has-text("Merge feature/tokens into main")'); g.wait_for_selector('#toast:has-text("Done. Restore point")'); idle()
    # console
    g.click('.dhead button:has-text("Console")'); g.fill('.cin','git status -sb'); g.press('.cin','Enter'); g.wait_for_function('document.querySelector(".out").textContent.includes("## main")')
    g.wait_for_selector('.cstop[disabled]'); g.fill('.cin','git nonsense'); g.press('.cin','Enter'); g.wait_for_timeout(2500); print('OUT',repr(g.inner_text('.out')[-600:]),'| input',g.input_value('.cin'),'| toast',g.inner_text('#toast'))
    g.press('.cin','ArrowUp'); print('history',g.input_value('.cin'))
    g.fill('.cin','sleep 20'); g.press('.cin','Enter'); g.wait_for_selector('.cstop:not([disabled])'); g.click('.cstop'); g.wait_for_selector('.cstop[disabled]')
    g.fill('.cin','echo <b>x</b> > made-by-console.txt'); g.fill('.cin','git log --oneline -3'); g.press('.cin','Enter'); g.wait_for_timeout(1200)
    g.wait_for_timeout(4000); g.screenshot(path='/tmp/b-graph.png')
    print('app commands logged', '$ git merge' in g.inner_text('.out'))
    g.set_viewport_size({'width':420,'height':800}); g.wait_for_timeout(200); print('narrow overflow',g.evaluate('drawer.scrollWidth-drawer.clientWidth'))
    g.set_viewport_size({'width':1600,'height':900}); g.keyboard.press('Escape'); g.wait_for_selector('#drawer',state='hidden')
    g.select_option('#lang','ar'); g.wait_for_timeout(400); g.click('#repos button.name'); g.wait_for_selector('.commit.headrow'); g.click('nav.refs .more >> nth=1'); g.wait_for_timeout(400); g.screenshot(path='/tmp/b-ar.png')
    print('errors',errs); g.evaluate('closeMenu(); drawer.close()'); g.select_option('#lang','en'); g.wait_for_timeout(300); g.click('#quit'); g.wait_for_timeout(700); b.close()

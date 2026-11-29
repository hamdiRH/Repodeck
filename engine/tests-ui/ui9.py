import sys,subprocess,os
from playwright.sync_api import sync_playwright
url,d=sys.argv[1:]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1600,'height':900},accept_downloads=True,permissions=['clipboard-read','clipboard-write']); g=ctx.new_page()
    errs=[]; prompts=[]; asked=[]
    g.on('pageerror',lambda e:errs.append(str(e))); g.on('response',lambda r: errs.append(r.url.split('?')[0].split('/')[-1]+' '+str(r.status)) if r.status>=400 and '/avatar' not in r.url else None)
    g.on('dialog',lambda x:(asked.append(x.message), x.accept(prompts.pop(0)) if x.type=='prompt' else x.accept())); g.goto(url)
    g.click('#tprojects'); g.fill('#folders',d+'/Projects'); g.click('#scan'); g.wait_for_selector('#repos button.name')
    # main window
    g.click('.star'); g.wait_for_selector('.star.on'); g.select_option('#fstatus','fav'); print('fav rows',g.locator('#repos button.name').count())
    g.select_option('#fstatus','pull'); g.wait_for_timeout(300); print('to pull rows',g.locator('#repos button.name').count()); g.select_option('#fstatus','')
    g.click('#fetchall'); g.wait_for_selector('#syncbox[open]'); print('fetch all:',g.inner_text('#syncrows')); g.click('#syncclose')
    g.click('#about'); print('about:',g.inner_text('#aversion'),'| versions',g.locator('#changes strong').count()); g.screenshot(path='/tmp/e-about.png'); g.click('#aboutclose')
    g.click('#taccounts'); g.click('#add'); g.fill('[name=username]','github-1'); g.fill('[name=name]','One'); g.fill('[name=email]','1@x.com'); g.select_option('[name=color]','#22d3ee'); g.click('#form button.main'); g.wait_for_selector('#accounts .card')
    print('card colour',g.get_attribute('#accounts .card','style')); g.click('#tprojects')
    g.click('#repos button.name'); g.wait_for_selector('.commit.wip')
    repo=g.evaluate('D.path'); git=lambda *a: subprocess.check_output(['git','-C',repo,*a]).decode()
    def idle(): g.wait_for_timeout(200); g.wait_for_function('D && !D.busy && D.view && !D.stale')
    msg=lambda: g.inner_text('#toast')
    # ignore + secret warning
    g.click('.file:has-text("notes.txt")',button='right'); print('file menu:',g.inner_text('.menu').replace('\n',' | ')); g.click('.menu button:has-text("Add to .gitignore")'); idle(); print('ignored','notes.txt' not in git('status','--porcelain'))
    g.click('.dhead button:has-text("Undo")'); idle()
    open(repo+'/.env','w').write('K=1\n'); g.evaluate('loadView()'); idle()
    g.fill('.side input[aria-label="Title"]','with env'); before=git('rev-parse','HEAD'); asked.clear()
    g.once('dialog',lambda x:None) if False else None
    g.evaluate("window._c=window.confirm; window.confirm=t=>{window._asked=t; return false}"); g.click('.side .row button:text-is("Commit")'); idle()
    print('secret warning:',g.evaluate('window._asked').replace('\n',' / '),'| committed',git('rev-parse','HEAD')!=before)
    g.evaluate('window.confirm=window._c'); os.remove(repo+'/.env'); os.remove(repo+'/notes.txt'); g.evaluate('loadView()'); idle()
    # export download, stash with name, view, drop
    with g.expect_download() as dl: g.click('.filetools button:has-text("Export patch")')
    print('download',dl.value.suggested_filename, os.path.getsize(dl.value.path())>0)
    prompts.append('half done'); g.click('.filetools button:has-text("Stash all")'); idle(); print('stash',git('stash','list').strip())
    g.click('nav.refs .refrow:has-text("half done")'); g.wait_for_selector('.diffhead button:has-text("Delete stash")'); g.screenshot(path='/tmp/e-stash.png'); g.click('.diffhead button:has-text("Delete stash")'); idle(); print('stash left',repr(git('stash','list')))
    # saved copies
    g.click('.dhead button:has-text("Saved copies")'); g.wait_for_selector('.item'); print('saved items',g.locator('.gpane .item').count()); g.screenshot(path='/tmp/e-saved.png')
    g.click('.item button:text-is("View") >> nth=0'); g.wait_for_selector('.diff'); g.click('.diffhead button:text-is("Back")')
    g.click('.item:has-text("Commit") button:text-is("Restore") >> nth=0'); idle(); print('stash back',git('stash','list').strip())
    g.click('.diffhead button:has-text("Back to graph")')
    # search
    g.click('.dhead button:text-is("Search")'); g.fill('.sinput','login'); g.press('.sinput','Enter'); g.wait_for_selector('.item.pick'); print('search',g.locator('.item.pick').count()); g.click('.item.pick'); g.wait_for_selector('.side h2'); g.screenshot(path='/tmp/e-search.png')
    g.click('.diffhead button:has-text("Back to graph") >> nth=0'); g.click('.side button:has-text("Back to changes")')
    # history actions
    row=lambda t: f'button.commit:has-text("{t}")'
    def pick(commit, item):
        g.locator('button.commit').filter(has=g.locator(f'.subject:text-is("{commit}")')).first.click(button='right'); g.click(f'.menu button:has-text("{item}")'); idle()
    pick('Add token store','Cherry-pick'); print('cherry',git('log','-1','--format=%s').strip(),'|',msg())
    pick('Add token store >> nth=0' if False else 'Fix login redirect','Create tag here') if False else None
    prompts.append('v9'); pick('Initial commit','Create tag here'); print('tag',git('tag','-l','v9').strip())
    pick('Initial commit','Revert') if False else None
    print('rows',[t.split(chr(10)) for t in g.locator('button.commit .subject').all_inner_texts()]); pick('Configure server port','keep changes staged'); print('head now',git('log','-1','--format=%s').strip(),'|',msg(),'|',asked[-1]); print('soft reset, staged:',git('diff','--cached','--name-only').split())
    g.click('.dhead button:has-text("Undo")'); idle(); print('undone',git('log','-1','--format=%s').strip())
    # amend
    g.check('label.check input'); idle(); print('amend title prefilled:',g.input_value('.side input[aria-label="Title"]'))
    g.fill('.side input[aria-label="Title"]','Add token store (amended)'); g.press('.side input[aria-label="Title"]','Control+Enter'); idle(); print('amended',git('log','-1','--format=%s').strip())
    # drag a branch onto the current one
    g.drag_and_drop('nav.refs .refrow:has-text("docs")','nav.refs .refrow.current'); g.wait_for_selector('.menu'); print('drop menu:',g.inner_text('.menu')); g.keyboard.press('Escape'); g.evaluate('closeMenu()')
    # report
    g.click('.dhead button:has-text("Console")'); g.click('.chead button:has-text("Copy report")'); g.wait_for_selector('#toast:has-text("Report copied")'); print('report head:',g.evaluate('navigator.clipboard.readText()').split('\n')[0]); g.click('.chead button:has-text("Hide")')
    # conflicts
    git('stash','push','-u') if git('status','--porcelain') else None
    git('checkout','-q','-b','c1','main'); open(repo+'/auth.go','w').write('theirs\n'); git('commit','-qam','theirs'); git('checkout','-q','main'); open(repo+'/auth.go','w').write('mine\n'); git('commit','-qam','mine')
    g.evaluate('loadView()'); idle()
    g.click('nav.refs .refrow:has-text("c1")',button='right'); g.click('.menu button:has-text("Merge c1 into main")'); g.wait_for_timeout(2500); print('after merge:',g.locator('.conflict').count(),'|',msg(),'|',g.locator('.problem').all_inner_texts(),'|',repr(git('status','--short')),git('log','-3','--format=%s')); g.wait_for_selector('.conflict'); idle(); g.screenshot(path='/tmp/e-conflict.png')
    g.evaluate('window._c=window.confirm; window.confirm=t=>{window._asked=t; return false}'); g.click('.conflict button:has-text("Mark solved")'); g.wait_for_selector('.problem'); idle(); print('mark early:',g.inner_text('.problem strong'),'|',g.evaluate('window._asked')); g.evaluate('window.confirm=window._c'); g.click('.problem button:has-text("Dismiss")')
    g.click('.conflict button:has-text("Keep their version")'); g.wait_for_selector('.conflict',state='detached'); idle(); print('file now',open(repo+'/auth.go').read().strip())
    g.click('.banner button:has-text("Continue")'); idle(); print('merged',git('log','-1','--format=%s').strip())
    g.set_viewport_size({'width':420,'height':800}); g.wait_for_timeout(200); print('narrow overflow drawer',g.evaluate('drawer.scrollWidth-drawer.clientWidth'))
    g.set_viewport_size({'width':1600,'height':900}); g.evaluate('drawer.close()')
    # reopen is instant from the last view
    g.click('#repos button.name'); print('reopen shows graph at once',g.locator('button.commit').count()>0); g.evaluate('drawer.close()')
    g.select_option('#lang','fr'); g.wait_for_timeout(300); g.click('#repos button.name'); g.wait_for_selector('button.commit'); g.screenshot(path='/tmp/e-fr.png'); g.evaluate('drawer.close()')
    g.select_option('#lang','ar'); g.wait_for_timeout(300); g.screenshot(path='/tmp/e-ar-main.png'); g.select_option('#lang','en'); g.wait_for_timeout(300)
    g.screenshot(path='/tmp/e-main.png')
    print('errors',errs); g.click('#quit'); g.wait_for_timeout(700); b.close()

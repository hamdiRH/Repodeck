import sys,os,time,subprocess
from playwright.sync_api import sync_playwright
url,d=sys.argv[1:]
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':1600,'height':900}); errs=[]
    g.on('pageerror',lambda e:errs.append(str(e))); g.on('dialog',lambda x:x.accept()); g.goto(url)
    g.click('#tprojects'); g.fill('#folders',d+'/Projects'); g.click('#scan'); g.click('#repos button.name'); g.wait_for_selector('.commit.wip')
    repo=g.evaluate('D.path'); head=lambda: subprocess.check_output(['git','-C',repo,'rev-parse','HEAD'])
    before=head(); lock=repo+'/.git/index.lock'
    for add_file in (True,False):
        open(lock,'w').close(); os.utime(lock,(time.time()-60,)*2)
        g.evaluate("draft(D.path).title='retry test'; doCommit(false)"); g.wait_for_selector('.problem'); g.wait_for_function('D && !D.busy')
        if add_file: open(repo+'/.env','w').write('SECRET=1\n')
        g.evaluate("applyFix('unlock')"); g.wait_for_timeout(2500)
        print('new file appeared' if add_file else 'unchanged files','-> committed:',head()!=before,'| toast:',g.inner_text('#toast'))
    print('errors',errs); g.evaluate('drawer.close()'); g.click('#quit'); g.wait_for_timeout(700); b.close()

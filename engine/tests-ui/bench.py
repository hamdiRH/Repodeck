# counts git processes per action; each is delayed 40 ms to imitate Windows
import json,os,subprocess,sys,time,tempfile,urllib.request,shutil
app=sys.argv[1]; D=tempfile.mkdtemp()
env=dict(os.environ,HOME=D,XDG_CONFIG_HOME=D+'/.c',GIT_CONFIG_NOSYSTEM='1'); env.pop('GIT_CONFIG_COUNT',None)
sh=lambda c,**k: subprocess.run(c,shell=True,check=True,env=env,capture_output=True,**k)
sh(f"git config --global user.name d; git config --global user.email d@x; git config --global init.defaultBranch main")
for i in range(25):
    sh(f"git init -q {D}/P/p{i} && cd {D}/P/p{i} && git remote add origin https://github.com/me/p{i}.git && echo 1 > f && git add f && git commit -qm one")
real=shutil.which('git'); os.mkdir(D+'/bin'); log=D+'/log'
open(D+'/bin/git','w').write(f'#!/bin/sh\necho "$*" >> {log}\nsleep 0.04\nexec {real} "$@"\n'); os.chmod(D+'/bin/git',0o755)
env['PATH']=D+'/bin:'+env['PATH']
p=subprocess.Popen([app],env=env,stdout=subprocess.PIPE,text=True); url=p.stdout.readline().split()[-1]
base,token=url.split('/#')
def api(name,body={}):
    open(log,'w').close(); t=time.time()
    r=urllib.request.urlopen(urllib.request.Request(base+'/api/'+name,data=json.dumps(body).encode(),headers={'X-Token':token}),timeout=120)
    d=json.load(r); return d,time.time()-t,len(open(log).readlines())
def show(label,name,body={}):
    d,t,n=api(name,body); print(f'{label:34s}{t*1000:7.0f} ms {n:4d} git processes'); return d
show('scan 25 projects','scan',{'folders':[D+'/P']})
show('load state (first)','state'); show('load state / switch tab (again)','tab',{'tab':'projects'})
show('status of all projects','git-status')
path=D+'/P/p3'
v=show('open project drawer','git-view',{'path':path,'git':{}})['view']
q={'branch':v['branch'],'operation':''}
show('create branch','git-branch',{'path':path,'git':dict(q,op='create',name='b1')})
q['branch']='b1'; open(path+'/f','w').write('2\n')
show('commit','git-commit',{'path':path,'git':dict(q,files=['f'],title='t')})
show('checkout','git-branch',{'path':path,'git':dict(q,op='checkout',ref='refs/heads/main')})
p.kill()

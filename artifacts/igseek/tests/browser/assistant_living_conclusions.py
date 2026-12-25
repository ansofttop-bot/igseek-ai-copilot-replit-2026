"""Real built Assistant /app in a local test fixture; no real user, upstream calls or auth bypass."""
import argparse, json, os
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
class Files(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
    def do_GET(self):
        if urlsplit(self.path).path=='/app':self.path='/index.html'
        super().do_GET()
def exercise(browser,origin,width,scale,lang):
    mobile=width==360
    en=lang=='en'
    tr=lambda a,b:a if en else b
    c=browser.new_context(viewport={'width':width,'height':844},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce',service_workers='block',locale=lang)
    c.set_default_timeout(10000);requests=[];errors=[];n=0
    secret='LIVING_PRIVATE_FIXTURE_9327'
    seed={'igseek:lang':lang,'igseek:has_logged_in':'1','igseek:clean_slate_v6':'1','igseek:local_user':json.dumps({'uid':'local_living_fixture','email':'qa@example.invalid','displayName':'QA','token':'local_fixture_only'})}
    c.add_init_script('Object.entries('+json.dumps(seed)+').forEach(([k,v])=>localStorage.setItem(k,v))')
    def route(r):
        req=r.request;u=urlsplit(req.url)
        requests.append((req.method,req.url,req.post_data or ''))
        if f'{u.scheme}://{u.netloc}'!=origin:r.abort('blockedbyclient');return
        if u.path.startswith('/api/'):r.fulfill(json={'ok':True,'data':{},'items':[],'files':[]});return
        r.continue_()
    c.route('**/*',route)
    try:
        p=c.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(origin+'/app?tab=assistant',wait_until='domcontentloaded')
        view=p.locator('.ig-assistant-view');expect(view).to_be_visible()
        if scale==2: p.add_style_tag(content='html{font-size:200%!important}')
        fox=p.get_by_role('button',name=tr('Open Assistant menu','Открыть меню ассистента'),exact=True)
        menu=p.get_by_role('dialog',name=tr('Assistant menu','Меню ассистента'),exact=True)
        title=tr('Living conclusion','Живой вывод')
        trigger=menu.get_by_role('button',name=title,exact=True)
        dlg=p.get_by_role('dialog',name=title,exact=True)
        orig=dlg.get_by_label(tr('Original CSV text','Текст исходного CSV'))
        updated=dlg.get_by_label(tr('Updated CSV text','Текст обновлённого CSV'))
        compare=dlg.get_by_role('button',name=tr('Recheck conclusions','Перепроверить выводы'))
        fixed=dlg.locator('.ig-living__baseline')
        def ok(label,val=True):
            nonlocal n
            assert val,(label,dlg.inner_text()[-1500:] if dlg.count() else 'dialog absent',errors)
            n+=1;print('PASS',width,scale,lang,label)
        def open_tool():
            fox.click();trigger.click();expect(dlg).to_be_visible()
        def verify(a,b,c):
            for name,status in [('sum',a),('count',b),('threshold',c)]:
                expect(dlg.locator(f'[data-claim={name}]')).to_have_attribute('data-status',status)
        def submit(text):
            updated.fill(text);expect(dlg.locator('[data-claim]')).to_have_count(0);compare.click()
        open_tool()
        ok('explicit, blank initial source',orig.input_value()=='')
        # Use unique private marker in a source ID for network/persistence checks.
        group=tr('North','Север');other=tr('South','Юг');head='id,group,qty\n'
        A=head+f'{secret},{group},5\nb,{other},8\nc,{group},3'
        B=A.replace(f'{group},5',f'{group},6').replace(f'{other},8',f'{other},500')
        dlg.locator('input[type=file]').set_input_files({'name':'real-local.csv','mimeType':'text/csv','buffer':A.encode()})
        expect(orig).to_have_value(A)
        dlg.get_by_label(tr('Group','Группа'),exact=True).fill(group)
        dlg.get_by_label(tr('Threshold','Порог суммы')).fill('9')
        dlg.get_by_role('button',name=tr('Check and fix baseline','Проверить и зафиксировать')).click()
        expect(fixed).to_be_visible();baseline=fixed.inner_text()
        ok('computed frozen source values',fixed.locator('dd').all_text_contents()==['8','2',tr('No','Нет')])
        submit(B);verify('changed','same','changed')
        card=dlg.locator('[data-claim=sum]');card.locator('summary').click()
        ok('exact support delta for selected group',card.locator('li').all_text_contents()==[secret+': 5 → 6'])
        submit(A.replace(f'{other},8',f'{other},500'));verify('same','same','same');ok('excluded outlier')
        submit('id,group\n'+f'{secret},{group}\nb,{other}\nc,{group}');verify('unknown','same','unknown');ok('missing column')
        submit(A.replace(f'{group},5',f'{group},'));verify('unknown','same','unknown');ok('blank quantity reason',tr('Blank qty','Пустых qty') in dlg.locator('[data-claim=sum]').inner_text())
        submit(A.replace(f'{group},5',f'{group},wrong'));verify('unknown','same','unknown');ok('invalid quantity reason',tr('Invalid qty','Недопустимых qty') in dlg.locator('[data-claim=sum]').inner_text())
        submit(A.replace(f'{group},5',f'{group},4').replace(f'{group},3',f'{group},4'));verify('same','same','same')
        card.locator('summary').click();ok('unchanged value but both changed evidence rows',card.locator('li').count()==2)
        submit(A+'\n'+f'{secret},{other},10');verify('unknown','unknown','unknown');ok('duplicate fails closed',dlg.locator('[data-claim] details').count()==0)
        submit('broken,"quote');ok('invalid file structure clears stale results',dlg.locator('[data-claim]').count()==0 and dlg.get_by_role('alert').count()==1)
        submit(A);verify('same','same','same');ok('A-B-A baseline immutable',fixed.inner_text()==baseline)
        # Long support evidence must be contained in the dialog.
        ok('no document/dialog horizontal overflow',p.evaluate('document.documentElement.scrollWidth <= innerWidth+1') and dlg.evaluate('e=>e.scrollWidth<=e.clientWidth+2'))
        p.keyboard.press('Escape');expect(dlg).to_have_count(0)
        ok('Escape leaves return to tool trigger',trigger.evaluate('e=>document.activeElement===e'))
        trigger.click();expect(orig).to_have_value('');ok('closing discards private input')
        p.keyboard.press('Escape');expect(dlg).to_have_count(0);p.keyboard.press('Escape');expect(menu).to_have_count(0)
        ok('no private data in storage',p.evaluate('(marker)=>Object.values(localStorage).concat(Object.values(sessionStorage)).every(v=>!v.includes(marker))',secret))
        ok('zero model calls or CSV leakage; unrelated app requests blocked/mocked',not any('/api/chat' in u or secret in data or secret in u for _,u,data in requests) and not errors)
    finally:c.close()
    return n
if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--chromium',required=True);a.add_argument('--dist',type=Path,default=Path(__file__).resolve().parents[2]/'dist/public');args=a.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Files,directory=str(args.dist))) as s:
        Thread(target=s.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                try:n=sum(exercise(b,f'http://127.0.0.1:{s.server_port}',w,z,l) for w,z,l in [(1280,1,'en'),(360,1,'ru'),(360,2,'ru')])
                finally:b.close()
        finally:s.shutdown()
    print(f'{n}/{n} assertions: actual built Assistant; synthetic local auth fixture, no real model/account.')

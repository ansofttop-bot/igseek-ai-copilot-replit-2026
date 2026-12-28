"""Fully built frontend, locally served over loopback. All auth/data synthetic, all external/API traffic blocked or mocked."""
import argparse, json, os, re, sys, tempfile
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
class Static(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
    def do_GET(self):
        if urlsplit(self.path).path=='/app':self.path='/index.html'
        super().do_GET()
def ok(msg):print('PASS '+msg,flush=True)
def place_file(loc,typ,name,body):
    loc.evaluate("""(e,[typ,name,body])=>{const d=new DataTransfer();d.items.add(new File([body],name,{type:'text/csv'}));const evt=typ==='paste'?new ClipboardEvent(typ,{clipboardData:d,bubbles:true,cancelable:true}):new DragEvent(typ,{dataTransfer:d,bubbles:true,cancelable:true});e.dispatchEvent(evt)}""",[typ,name,body])
def exercise(browser,origin,tab,baseline=False):
    sec='QA_TWIN_PRIVATE_9276'
    pfx=tab+': '
    ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,locale='ru-RU',service_workers='block',reduced_motion='reduce')
    ctx.set_default_timeout(7000)
    seed={'igseek:lang':'ru','igseek:has_logged_in':'1','igseek:clean_slate_v6':'1','igseek:local_user':json.dumps({'uid':'local_qa_twin_user','email':'qa@example.invalid','displayName':'QA','token':'fixture_only'})}
    ctx.add_init_script('Object.entries('+json.dumps(seed)+').forEach(([k,v])=>localStorage.setItem(k,v))')
    ctx.add_init_script("""globalThis.qaWrites=[];const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){qaWrites.push(String(k)+':'+String(v));return s.call(this,k,v)};for(const k of ['put','add']){const f=IDBObjectStore.prototype[k];IDBObjectStore.prototype[k]=function(...args){qaWrites.push(JSON.stringify(args));return f.apply(this,args)}}""")
    requests=[];errors=[]
    def route(r):
        req=r.request;u=urlsplit(req.url)
        try: q=req.post_data or ''
        except:q=''
        requests.append([req.method,req.url,q])
        if f'{u.scheme}://{u.netloc}'!=origin:r.abort('blockedbyclient');return
        if u.path.startswith('/api/'):r.fulfill(json={'ok':True,'data':{},'items':[],'files':[],'projects':[]});return
        r.continue_()
    ctx.route('**/*',route)
    try:
        p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(origin+'/app?tab='+tab,wait_until='domcontentloaded')
        box=p.locator('form.seek-compose textarea:visible, .ig-assistant-view .seek-compose textarea:visible').first
        try:expect(box).to_be_visible(timeout=12000)
        except:print('DIAG:',p.locator('body').inner_text()[:1000],p.locator('textarea').evaluate_all("es=>es.map(e=>[e.className,e.placeholder])"));raise
        def enter(txt):
            box.fill(txt)
            form=box.locator('xpath=ancestor::form[1]')
            if form.count(): form.evaluate('f=>f.requestSubmit()')
            else:box.press('Enter')
        def check_regular():
            # Positive control: normal Chat composer remains a file target.
            place_file(box,'drop','normal-attachment.csv','sample\n42')
            expect(p.get_by_text('normal-attachment.csv',exact=True).first).to_be_visible()
            ok(pfx+'ordinary file drag/drop produces an attachment chip')
        if baseline:
            if tab=='chat':check_regular()
            return
        enter('/twin')
        twin=p.locator('[data-igseek-local-tool="twin"]');expect(twin).to_be_visible()
        pane=twin.locator('section[aria-label="IGseek Twin"]');expect(pane).to_be_visible()
        start=len(requests)
        for loc in (pane,twin):
            for typ in ('paste','drop'):place_file(loc,typ,sec+'-dropped.csv','abc\n'+sec)
        f=pane.locator('input[type=file]')
        header='<em data-qa-marker=twin>'+sec+'</em>'
        source=header+';note\n'+sec+';=SUM(10,11)\n'+sec+';publictext\n'
        f.set_input_files({'name':sec+'.csv','mimeType':'text/csv','buffer':source.encode()})
        expect(pane.locator('select').nth(1)).to_contain_text(sec)
        assert not pane.locator('em[data-qa-marker]').count(), 'literal schema rendered as markup'
        pane.get_by_role('button',name=re.compile('Создать и проверить|Generate and verify')).click()
        dl=pane.get_by_role('button',name=re.compile('Скачать синтетический CSV|Download synthetic'))
        expect(dl).to_be_visible()
        with p.expect_download() as downloaded:dl.click()
        d=downloaded.value;assert d.suggested_filename=='igseek-twin.csv'
        txt=Path(d.path()).read_text()
        assert txt.splitlines()==['record,key','sample-A,group-A','sample-B,group-A']
        assert sec not in txt and '=SUM' not in txt
        ok(pfx+'real download reproduces duplicate, strips schema, private markers and formula-like text')
        assert not p.get_by_text(sec+'-dropped.csv',exact=True).count()
        assert sec not in p.evaluate("JSON.stringify([localStorage,sessionStorage,qaWrites])"),'Twin content entered storage'
        assert sec not in json.dumps(requests[start:]),'Twin content sent in request'
        assert not [u for _,u,_ in requests[start:] if re.search(r'/api/(?:chat|library|upload)(?:/|$|\?)',u)]
        ok(pfx+'private picker and nested/wrapper paste/drop do not hit normal file handler, requests or stores')
        f.set_input_files({'name':'normal.csv','mimeType':'text/csv','buffer':b'code\nA\nB\n'})
        pane.get_by_role('button',name=re.compile('Создать и проверить|Generate and verify')).click()
        expect(pane.get_by_role('alert')).to_contain_text(re.compile('не найдена|No such issue',re.I));expect(dl).to_have_count(0)
        ok(pfx+'new clean input clears previous result; no broken download remains')
        pane.get_by_role('button',name=re.compile('Закрыть|Close')).click()
        expect(pane).to_have_count(0)
        enter('/canon')
        canon=p.locator('[data-igseek-local-tool="canon"] section[aria-label="IGseek Canon"]')
        expect(canon).to_be_visible()
        canon.get_by_role('button',name=re.compile('Пример с маяком|Lighthouse example')).click()
        canon.get_by_role('button',name=re.compile('Показать последствия|Preview the impact')).click()
        cbs=canon.locator('input[type=checkbox]');expect(cbs).to_have_count(3)
        assert not any(cbs.nth(i).is_checked() for i in range(3))
        canon.get_by_role('button',name=re.compile('Отмена|Cancel')).click()
        canon.get_by_role('button',name=re.compile('Показать последствия|Preview the impact')).click()
        cbs.nth(0).set_checked(True);canon.get_by_role('button',name=re.compile('Применить \\(1\\)|Apply \\(1\\)')).click()
        with p.expect_download() as cd:canon.get_by_role('button',name=re.compile('Скачать копию JSON|Download JSON copy')).click()
        exported=json.loads(Path(cd.value.path()).read_text())
        assert len(exported['links'])==3 and sum(l['basis']==exported['fact'] for l in exported['links'])==1
        assert not p.evaluate("Object.keys(localStorage).some(k=>k.startsWith('igseek:canon:v1:'))")
        ok(pfx+'preview/cancel unchecked; explicit selection changes just one of 3 exported copies, no auto-persistence')
        canon.get_by_role('button',name=re.compile('Закрыть Canon|Close Canon')).click()
        if tab=='chat':check_regular()
        assert not errors,errors
    finally:ctx.close()
if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--dist',type=Path,required=True);a.add_argument('--chromium',default='/usr/bin/chromium');a.add_argument('--baseline',action='store_true');a.add_argument('--tab',choices=['chat','assistant','both'],default='both');args=a.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Static,directory=str(args.dist))) as s:
        Thread(target=s.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b=pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                try:
                    for tab in (['chat','assistant'] if args.tab=='both' else [args.tab]):exercise(b,f'http://127.0.0.1:{s.server_port}',tab,args.baseline)
                finally:b.close()
        finally:s.shutdown()

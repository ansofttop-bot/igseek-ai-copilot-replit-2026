"""Small visible viewport/large text history regression with local SSE only."""
import argparse,json,re,sys
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Event,Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
params=argparse.ArgumentParser()
params.add_argument("app",nargs="?",default=Path(__file__).resolve().parents[2])
params.add_argument("--chromium")
params.add_argument("--screens",type=Path)
args=params.parse_args()
app=Path(args.app).resolve()
sys.path.insert(0,str(app/'tests/browser'))
from assistant_threads import ThreadFixture
def run(browser, srv, lang, width, height, scale):
    en=lang=='en'
    origin='http://127.0.0.1:'+str(srv.server_port)
    t=lambda a,b:a if en else b
    c=browser.new_context(viewport={'width':width,'height':max(740,height)},is_mobile=width<400,has_touch=width<400,locale=lang,reduced_motion='reduce',service_workers='block',color_scheme='dark')
    c.set_default_timeout(5000)
    uid='short_history_fixture'
    old=[{'id':'legacy-user','role':'user','content':'Old topic','createdAt':'2025-01-01T10:00:00Z'},{'id':'legacy-answer','role':'assistant','content':'Old answer','createdAt':'2025-01-01T10:00:01Z'}]
    seed={'igseek:local_user':json.dumps({'uid':uid,'email':'ux@example.invalid','token':'fixture_only'}),'igseek:lang':lang,'igseek:theme':'dark','igseek:clean_slate_v6':'1','igseek:has_logged_in':'1',f'igseek:assistant-chat:v1:{uid}':json.dumps(old)}
    c.add_init_script('Object.entries('+json.dumps(seed)+').forEach(([k,v])=>localStorage.setItem(k,v))')
    srv.hold,srv.requests,srv.release=True,[],Event()
    def intercept(r):
        u=urlsplit(r.request.url)
        if (u.scheme+'://'+u.netloc)!=origin:return r.abort()
        if u.path.startswith('/api/') and not (u.path=='/api/chat' and r.request.method=='POST'):
            return r.fulfill(json={'ok':True,'data':{},'files':[],'items':[],'messages':[],'projects':[]})
        return r.continue_()
    c.route('**/*',intercept)
    p=c.new_page();err=[];p.on('pageerror',lambda e:err.append(str(e)))
    p.goto(origin+'/app?tab=assistant',wait_until='domcontentloaded')
    appview=p.locator('.ig-assistant-view');fox=p.locator('[data-fox-task-trigger]')
    fox.wait_for();feed=appview.get_by_role('region',name=t('Assistant conversation','Диалог с ассистентом'))
    expect(feed.get_by_text('Old answer',exact=True)).to_be_visible()
    field=appview.locator('form[data-assistant-composer] textarea');field.fill('Unsent first draft')
    if scale>100:p.add_style_tag(content=':root{font-size:200%!important}')
    try:
        # Keep 740 height for composer and shrink once an actual fixture stream is active.
        fox.focus();p.keyboard.press('Enter')
        menu=p.get_by_role('dialog',name=t('Assistant menu','Меню ассистента'),exact=True)
        create=menu.get_by_role('button',name=t('New assistant chat','Новый диалог ассистента'),exact=True)
        create.focus();p.keyboard.press('Enter')
        expect(menu).to_have_count(0)
        expect(field).to_have_value('')
        field.fill('Second topic')
        appview.get_by_role('button',name=t('Send','Отправить'),exact=True).click()
        expect(feed.get_by_text('Partial reply',exact=True)).to_be_visible()
        p.set_viewport_size({'width':width,'height':height})
        fox.focus();p.keyboard.press('Enter')
        trigger=menu.get_by_role('button',name=re.compile('^'+t('Chat history:','История диалогов:')))
        trigger.focus();p.keyboard.press('Enter')
        d=p.get_by_role('dialog',name=t('Chat history','История диалогов'),exact=True)
        expect(d).to_be_visible()
        expect(d.get_by_text(t('Opening another chat stops this reply and keeps the text so far.','При смене диалога ответ остановится. Полученный текст сохранится.'),exact=True)).to_be_visible()
        old=d.get_by_role('button',name='Old topic',exact=True)
        list_el=d.get_by_role('list')
        metrics=list_el.evaluate("""l=>{let b=l.querySelector('button'),d=l.closest('[role=dialog]'),r=l.getBoundingClientRect();return {listHeight:r.height,listScrollHeight:l.scrollHeight,dialogHeight:d.getBoundingClientRect().height,overflowX:d.scrollWidth-d.clientWidth,firstTargetHeight:b.getBoundingClientRect().height}}""")
        assert metrics['listHeight'] >= 44 and metrics['overflowX'] <= 1, metrics
        if args.screens:
            args.screens.mkdir(parents=True,exist_ok=True)
            p.screenshot(path=str(args.screens/f'green-{lang}-{width}-{height}-{scale}.png'),animations='disabled')
        # Escape closes the scope-local picker and returns focus to its triggering control.
        p.keyboard.press('Escape');expect(d).to_have_count(0);expect(trigger).to_be_focused()
        p.keyboard.press('Enter');expect(d).to_be_visible()
        if en:
            # Traverse the actual keyboard order. No programmatic focus on the target.
            for _ in range(10):
                if old.evaluate("e=>e===document.activeElement"):break
                p.keyboard.press('Tab')
            expect(old).to_be_focused()
        else:
            old.scroll_into_view_if_needed()
        # At ordinary scroll position this must be a genuinely visible, hittable target.
        reach=old.evaluate("""b=>{let r=b.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h===b||b.contains(h)}""")
        assert reach,metrics
        if args.screens:
            p.screenshot(path=str(args.screens/f'green-target-{lang}-{width}-{height}-{scale}.png'),animations='disabled')
        if en:p.keyboard.press('Enter')
        else:old.click(timeout=1700)
        expect(feed.get_by_text('Old answer',exact=True)).to_be_visible()
        expect(field).to_have_value('Unsent first draft')
        expect(d).to_have_count(0)
        srv.release.set()
        # The previous synthetic stream may still send a late frame after the switch.
        p.wait_for_timeout(250)
        expect(feed.get_by_text(re.compile("LATE TOKEN"))).to_have_count(0)
        assert len(srv.requests)==1,srv.requests
        assert not err,err
        print(json.dumps({'lang':lang,'width':width,'height':height,'scale':scale,'selection':'keyboard' if en else 'pointer','reachable':reach,**metrics},ensure_ascii=False),flush=True)
    finally:
        srv.release.set();c.close()
with ThreadingHTTPServer(('127.0.0.1',0),partial(ThreadFixture,directory=str(app/'dist/public'))) as srv:
    Thread(target=srv.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        br=pw.chromium.launch(executable_path=str(Path(args.chromium).resolve()) if args.chromium else None,args=['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        # Test at normal viewport first, then adapt keyboard-height simulation before opening history.
        try:
            for lang,width,height,scale in [('ru',360,480,200),('en',360,480,200),('ru',360,740,200),('en',1280,900,100)]:
                run(br,srv,lang,width,height,scale)
        finally:br.close();srv.shutdown()

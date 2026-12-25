"""Browser manual control expiry/feedback in actual Assistant, with local fixtures only."""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from queue import Queue
from threading import Thread
from urllib.parse import urlsplit
import json, sys
from playwright.sync_api import expect, sync_playwright
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--app',type=Path,default=Path(__file__).resolve().parents[2])
parser.add_argument('--chromium',required=True)
parser.add_argument('--screens',type=Path)
parser.add_argument('--red',action='store_true')
args=parser.parse_args()
app=args.app.resolve()
sys.path.insert(0,str(app/'tests/browser'))
from assistant_reading import Fixture
from assistant_browser_preview import JPEG

def run(browser, srv, lang, width, height, scale, code):
    en=lang=='en'; t=lambda a,b:a if en else b
    origin=f'http://127.0.0.1:{srv.server_port}'
    mobile=width<400
    c=browser.new_context(viewport={'width':width,'height':max(740,height)},is_mobile=mobile,has_touch=mobile,reduced_motion='reduce',service_workers='block',locale=lang,color_scheme='dark')
    c.set_default_timeout(8000)
    uid='browser_expiry_fixture'
    seed={'igseek:lang':lang,'igseek:theme':'dark','igseek:has_logged_in':'1','igseek:clean_slate_v6':'1','igseek:local_user':json.dumps({'uid':uid,'email':'ux@example.invalid','token':'fixture_only'})}
    c.add_init_script('Object.entries('+json.dumps(seed)+').forEach(([k,v])=>localStorage.setItem(k,v))')
    requests=[]; controls=[]; failures=[code]
    frame={'status':'ready','action':'open','url':'https://example.test/','title':'Example fixture','screenshot':JPEG}
    def intercept(route):
        req=route.request;u=urlsplit(req.url)
        if f'{u.scheme}://{u.netloc}'!=origin:return route.abort('blockedbyclient')
        if u.path=='/api/chat' and req.method=='POST':
            requests.append(req.post_data_json)
            return route.fulfill(content_type='text/event-stream; charset=utf-8',body='event: browser_preview\ndata: '+json.dumps(frame)+'\n\nevent: delta\ndata: "Local fixture answer."\n\nevent: done\ndata: {}\n\n')
        if u.path=='/api/browser-control' and req.method=='POST':
            body=req.post_data_json; action=body['action'];controls.append(action)
            if action=='manual_takeover':return route.fulfill(json={'ok':True,'controlId':'fixture-control','frameId':'fixture-frame','preview':frame})
            if action=='manual_refresh' and failures:return route.fulfill(status=409,json={'ok':False,'code':failures.pop(0)})
            if action=='manual_release':return route.fulfill(json={'ok':True,'preview':frame})
            raise AssertionError('unexpected browser fixture action: '+action)
        if u.path.startswith('/api/'):return route.fulfill(json={'ok':True,'data':{},'files':[],'items':[],'messages':[],'projects':[]})
        return route.continue_()
    c.route('**/*',intercept)
    p=c.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
    try:
        p.goto(origin+'/app?tab=assistant',wait_until='domcontentloaded')
        assistant=p.locator('.ig-assistant-view')
        field=assistant.locator('form[data-assistant-composer] textarea')
        field.fill('Open example.test')
        assistant.get_by_role('button',name=t('Send','Отправить'),exact=True).click()
        card=assistant.locator('[data-browser-preview]');expect(card).to_be_visible()
        expect(assistant.get_by_text('Local fixture answer.',exact=True)).to_be_visible()
        field.fill('Unsent fixture draft')
        send=assistant.locator('button[aria-label='+json.dumps(t('Send','Отправить'),ensure_ascii=False)+']')
        expect(send).to_be_enabled()
        expect(card.get_by_role('img')).to_have_count(1)
        if scale>100:p.add_style_tag(content=':root{font-size:200%!important}')
        p.set_viewport_size({'width':width,'height':height})
        takeover=card.get_by_role('button',name=t('Take control','Взять управление на себя'),exact=True)
        takeover.click()
        d=card.locator('dialog'); expect(d).to_be_visible();expect(d.get_by_text(t('You control the browser','Вы управляете браузером'),exact=True)).to_be_visible()
        expect(send).to_be_disabled()
        refresh=d.get_by_role('button',name=t('Refresh preview','Обновить снимок'),exact=True)
        if en:
            refresh.focus();p.keyboard.press('Enter')
        else:refresh.click()
        # Fatal expiry removes the manual action panel. Nonfatal stale frame keeps it.
        fatal=code in ('browser_manual_expired','browser_no_session','browser_auth_required')
        if fatal:expect(send).to_be_enabled();expect(d.get_by_role('button',name=t('Return control to AI','Вернуть управление ИИ'))).to_have_count(0)
        else:expect(send).to_be_disabled();expect(refresh).to_be_enabled()
        message={'browser_manual_expired':t('Browser session or control expired. Open a page or take control again.','Сеанс или ручное управление истекли. Открой страницу или перехвати управление заново.'),'browser_no_session':t('Browser session or control expired. Open a page or take control again.','Сеанс или ручное управление истекли. Открой страницу или перехвати управление заново.'),'browser_auth_required':t('Sign in again.','Войди в аккаунт заново.'),'browser_stale_frame':t('Page changed. Refresh the preview.','Страница изменилась. Обнови снимок.')}[code]
        visible=d.get_by_role('alert').count()>0 and d.get_by_role('alert').is_visible()
        evidence={'lang':lang,'width':width,'height':height,'scale':scale,'code':code,'alert_visible_in_open_dialog':visible,'control_requests':controls[:],'chat_requests':len(requests),'modal_open':d.evaluate('e=>e.open')}
        print(json.dumps(evidence,ensure_ascii=False),flush=True)
        if args.screens:
            args.screens.mkdir(parents=True,exist_ok=True)
            p.screenshot(path=str(args.screens/f'{lang}-{width}-{height}-{scale}-{code}.png'),animations='disabled')
        if args.red:
            assert not visible, 'red should reproduce hidden expiry feedback';return
        expect(d.get_by_role('alert')).to_have_text(message,timeout=2000)
        alert=d.get_by_role('alert')
        if fatal:
            expect(alert).to_be_focused();expect(alert).to_be_in_viewport()
        else:alert.scroll_into_view_if_needed();expect(alert).to_be_in_viewport()
        assert d.evaluate('e=>e.scrollWidth-e.clientWidth')<=1,'horizontal overflow'
        close=d.get_by_role('button',name=t('Close preview','Закрыть превью'),exact=True)
        if en:p.keyboard.press('Escape')
        else:close.click()
        expect(d).not_to_be_visible()
        expect(card.get_by_role('alert')).to_have_text(message)
        expect(field).to_have_value('Unsent fixture draft')
        # Closing/reopening doesn't trigger extra requests; new deliberate takeover/release does.
        assert len(requests)==1 and controls==['manual_takeover','manual_refresh'],(requests,controls)
        if fatal:
            expect(takeover).to_be_enabled();takeover.click()
            expect(d).to_be_visible();expect(d.get_by_role('alert')).to_have_count(0)
        else:
            card.get_by_role('button',name=t('Manual controls','Ручное управление'),exact=True).click()
            expect(d.get_by_role('alert')).to_have_text(message)
        d.get_by_role('button',name=t('Return control to AI','Вернуть управление ИИ'),exact=True).click()
        expect(d).not_to_be_visible();expect(send).to_be_enabled()
        expect(card.get_by_role('alert')).to_have_count(0)
        assert controls==(['manual_takeover','manual_refresh','manual_takeover','manual_release'] if fatal else ['manual_takeover','manual_refresh','manual_release']),controls
        assert not errors,errors
    finally:c.close()

with ThreadingHTTPServer(('127.0.0.1',0),partial(Fixture,directory=str(app/'dist/public'))) as srv:
    srv.frames=Queue();Thread(target=srv.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        br=pw.chromium.launch(executable_path=str(Path(args.chromium).resolve()),args=['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            tests=[('ru',360,480,200,'browser_manual_expired'),('en',360,740,200,'browser_no_session'),('en',1280,900,100,'browser_auth_required')]
            if not args.red:tests+=[('ru',390,844,100,'browser_stale_frame')]
            for params in tests:run(br,srv,*params)
        finally:br.close();srv.shutdown()

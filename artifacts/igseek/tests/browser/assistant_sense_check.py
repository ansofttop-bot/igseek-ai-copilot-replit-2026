"""Actual built Assistant UI in a local synthetic account fixture. No production or real model."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
import argparse,json,re
from playwright.sync_api import sync_playwright,expect
class Files(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
    def do_GET(self):
        if urlsplit(self.path).path=='/app':self.path='/index.html'
        super().do_GET()
def exercise(browser,origin,width,height,scale,lang):
    en=lang=='en';tr=lambda a,b:a if en else b
    c=browser.new_context(viewport={'width':width,'height':height},is_mobile=width==360,has_touch=width==360,reduced_motion='reduce',service_workers='block',locale=lang)
    c.set_default_timeout(10000);requests=[];errors=[];n=0
    secret='SENSE_LOCAL_ONLY_7261'
    seed={'igseek:lang':lang,'igseek:has_logged_in':'1','igseek:clean_slate_v6':'1','igseek:local_user':json.dumps({'uid':'local_sense_fixture','email':'qa@example.invalid','displayName':'QA','token':'local_fixture_only'})}
    c.add_init_script('Object.entries('+json.dumps(seed)+').forEach(([k,v])=>localStorage.setItem(k,v))')
    def route(r):
        req=r.request;u=urlsplit(req.url);requests.append((req.method,req.url,req.post_data or ''))
        if f'{u.scheme}://{u.netloc}'!=origin:r.abort('blockedbyclient');return
        if u.path.startswith('/api/'):r.fulfill(json={'ok':True,'data':{},'items':[],'files':[]});return
        r.continue_()
    c.route('**/*',route)
    try:
        p=c.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(origin+'/app?tab=assistant',wait_until='domcontentloaded')
        expect(p.locator('.ig-assistant-view')).to_be_visible()
        if scale==2:p.add_style_tag(content='html{font-size:200%!important}')
        fox=p.get_by_role('button',name=tr('Open Assistant menu','Открыть меню ассистента'),exact=True)
        menu=p.get_by_role('dialog',name=tr('Assistant menu','Меню ассистента'),exact=True)
        title=tr('Meaning check','Сверка смыслов');trigger=menu.get_by_role('button',name=title,exact=True);dlg=p.get_by_role('dialog',name=title,exact=True)
        def ok(label,val=True):
            nonlocal n
            assert val,(label,dlg.inner_text()[-2000:] if dlg.count() else 'dialog absent',errors)
            n+=1;print('PASS',width,height,scale,lang,label)
        def open_tool():
            fox.click();trigger.click();expect(dlg).to_be_visible()
        def click(a,b):dlg.get_by_role('button',name=tr(a,b),exact=True).click()
        def text(a,b):return dlg.get_by_label(re.compile("^"+re.escape(tr(a,b))))
        def heading(a,b):expect(dlg.get_by_role('heading',name=tr(a,b),exact=True)).to_be_focused()
        def neutral(h_a,h_b):
            heading(h_a,h_b)
            ok('neutral handoff: no case/choice inputs or previous answers',dlg.locator('input,textarea,blockquote,dl').count()==0 and secret not in dlg.inner_text())
            # The opaque scrim must be visible above the prior UI at a point outside the dialog.
            scrim=p.locator('.ig-sense-scrim');expect(scrim).to_be_visible()
            ok('opaque full-window scrim',scrim.evaluate("""e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();const bg=s.backgroundColor;return s.opacity==='1'&&!bg.includes('rgba')&&bg!=='transparent'&&s.backdropFilter==='none'&&r.width>=innerWidth-1&&r.height>=innerHeight-1&&r.top<=1&&r.left<=1}"""))
        def answer(a,b):
            verify=dlg.get_by_role('button',name=tr('Confirm my choice','Подтвердить мой выбор'))
            expect(verify).to_be_disabled()
            dlg.get_by_label(tr(a,b),exact=True).check()
            expect(verify).to_be_disabled()
            dlg.get_by_label(tr('I allow my choice to be shown after both have answered.','Разрешаю показать мой выбор, когда оба ответят.')).check()
            verify.click()
        open_tool()
        ok('explicit no account privacy warning present',tr('not a private or anonymous vote','не приватное или анонимное голосование') in dlg.inner_text() and tr('access your account','доступ к аккаунту') in dlg.inner_text())
        q=tr('The mockup must be ready by Friday.','Макет должен быть готов к пятнице.')
        brief=q+' '+secret
        ex=tr('The mockup is clickable but has placeholder images.','Макет кликабельный, но изображения временные.')
        rule=tr('All images and labels must be final and clickable by Friday.','К пятнице все изображения и подписи должны быть финальными, а элементы кликабельными.')
        second=tr('All images are final, labels are correct and each link works.','Все изображения финальные, подписи корректные, все ссылки работают.')
        ok('blank original fields, no automatic transcript',text('Brief','Бриф').input_value()=='')
        text('Brief','Бриф').fill(brief);text('Exact quote from the brief','Точная цитата из брифа').fill(q+' invalid');text('Boundary example','Пограничный пример').fill(ex)
        start=dlg.get_by_role('button',name=tr('Start with participant 1','Начать с первого участника'))
        expect(start).to_be_disabled()
        text('We both understand the device-sharing limitation.','Мы оба понимаем ограничения при передаче устройства.').check();start.click()
        ok('not an exact quote fails',dlg.get_by_role('alert').count()==1)
        text('Exact quote from the brief','Точная цитата из брифа').fill(q);start.click()
        heading('Participant 1','Первый участник')
        answer('Yes','Да');neutral('Pass the device','Передайте устройство');click('I am participant 2','Я второй участник')
        heading('Participant 2','Второй участник')
        ok('B has fresh unchecked radio and consent',dlg.locator('input:checked').count()==0 and dlg.locator('dl').count()==0)
        answer('No','Нет');neutral('Ready to look together?','Готовы посмотреть вместе?');click('Reveal both choices','Показать оба ответа')
        heading('Compare the choices','Сравните ответы')
        ok('mismatch cannot choose easy new example or confirm',dlg.get_by_role('button',name=tr('Check a new example','Проверить другой пример')).count()==0 and dlg.locator('dd').all_text_contents()==[tr('Yes','Да'),tr('No','Нет')])
        text('Clarified rule','Уточнённая формулировка').fill(q+'!!!')
        text('We have discussed the difference and changed the wording.','Мы обсудили расхождение и изменили формулировку.').check();click('Recheck the same example','Проверить тот же пример')
        ok('cosmetic punctuation rejected',dlg.get_by_role('alert').count()==1)
        text('Clarified rule','Уточнённая формулировка').fill(rule)
        text('We have discussed the difference and changed the wording.','Мы обсудили расхождение и изменили формулировку.').check();click('Recheck the same example','Проверить тот же пример')
        heading('Participant 1','Первый участник')
        ok('same disputed example forced under revised wording',ex in dlg.inner_text() and rule in dlg.inner_text() and dlg.locator('input:checked').count()==0)
        answer('No','Нет');neutral('Pass the device','Передайте устройство');click('I am participant 2','Я второй участник');answer('No','Нет');neutral('Ready to look together?','Готовы посмотреть вместе?');click('Reveal both choices','Показать оба ответа')
        ok('same-case retest only unlocks new example',dlg.locator('dd').all_text_contents()==[tr('No','Нет'),tr('No','Нет')] and dlg.get_by_role('button',name=tr('Participant 1: confirm','Первый участник: подтверждаю')).count()==0)
        click('Check a new example','Проверить другой пример')
        text('New example','Новый пример').fill(ex.upper()+'!');click('Check new example','Проверить новый пример');ok('repeated example rejected',dlg.get_by_role('alert').count()==1)
        text('New example','Новый пример').fill(second);click('Check new example','Проверить новый пример');answer('Yes','Да');neutral('Pass the device','Передайте устройство');click('I am participant 2','Я второй участник');answer('Yes','Да');neutral('Ready to look together?','Готовы посмотреть вместе?');click('Reveal both choices','Показать оба ответа')
        ok('new case matches and prior retest visible under same rule',second in dlg.inner_text() and ex in dlg.inner_text())
        a=dlg.get_by_role('button',name=tr('Participant 1: confirm','Первый участник: подтверждаю'));expect(a).to_be_disabled()
        text('I confirm my choices on these two examples only.','Подтверждаю свои ответы только на этих двух примерах.').check();a.click();neutral('Pass the device','Передайте устройство')
        click('I am participant 2; continue confirmation','Я второй участник; продолжить подтверждение')
        heading('Participant 2: confirmation','Второй участник: подтверждение')
        b=dlg.get_by_role('button',name=tr('Participant 2: confirm','Второй участник: подтверждаю'));expect(b).to_be_disabled()
        text('I confirm my choices on these two examples only.','Подтверждаю свои ответы только на этих двух примерах.').check();b.click()
        heading('Both confirmed these examples','Оба подтвердили эти примеры')
        ok('final bounded to exactly two current examples, no full agreement',rule in dlg.inner_text() and ex in dlg.inner_text() and second in dlg.inner_text() and tr('does not establish agreement on the entire brief','не доказывает согласие по всему брифу') in dlg.inner_text())
        ok('responsive, no horizontal overflow',p.evaluate('document.documentElement.scrollWidth <= innerWidth+1') and dlg.evaluate('e=>e.scrollWidth<=e.clientWidth+2'))
        click('Close without saving','Закрыть без сохранения');expect(dlg).to_have_count(0);ok('close returns focus to trigger',trigger.evaluate('e=>document.activeElement===e'))
        trigger.click();expect(text('Brief','Бриф')).to_have_value('');ok('reopen clears prior session',secret not in dlg.inner_text())
        # A browser lifecycle event cannot leave any prior state.
        click('Try an example','Подставить пример');text('We both understand the device-sharing limitation.','Мы оба понимаем ограничения при передаче устройства.').check();start.click();answer('Depends','Зависит');neutral('Pass the device','Передайте устройство')
        p.evaluate("window.dispatchEvent(new Event('pagehide'))");expect(dlg).to_have_count(0)
        trigger.click();expect(text('Brief','Бриф')).to_have_value('');ok('pagehide disposes pending private choice')
        # Actual TanStack SPA pushState, without popstate. Conversation stays mounted.
        click('Try an example','Подставить пример');text('We both understand the device-sharing limitation.','Мы оба понимаем ограничения при передаче устройства.').check();start.click();answer('Yes','Да')
        p.evaluate("history.pushState(history.state,'','/app?tab=assistant&mode=plans')")
        expect(p.locator('[data-assistant-mode=plans]')).to_be_visible();expect(dlg).to_have_count(0)
        p.evaluate("history.pushState(history.state,'','/app?tab=assistant')")
        expect(p.locator('[data-assistant-mode=conversation]')).to_be_visible();expect(dlg).to_have_count(0)
        if not menu.count():fox.click()
        trigger.click();expect(text('Brief','Бриф')).to_have_value('');ok('SPA mode change without popstate disposes session; return never reopens old answers')
        p.keyboard.press('Escape');expect(dlg).to_have_count(0);p.keyboard.press('Escape');expect(menu).to_have_count(0)
        ok('no model or CSV/brief leakage; storage contains no supplied marker',not any('/api/chat' in u or secret in data or secret in u for _,u,data in requests) and p.evaluate('(m)=>Object.values(localStorage).concat(Object.values(sessionStorage)).every(v=>!v.includes(m))',secret) and not errors)
    finally:c.close()
    return n
if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--chromium',required=True);a.add_argument('--dist',type=Path,default=Path(__file__).resolve().parents[2]/'dist/public');args=a.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Files,directory=str(args.dist))) as s:
        Thread(target=s.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                try:n=sum(exercise(b,f'http://127.0.0.1:{s.server_port}',w,h,z,l) for w,h,z,l in [(1280,844,1,'en'),(360,740,1,'ru'),(360,480,2,'ru')])
                finally:b.close()
        finally:s.shutdown()
    print(f'{n}/{n} assertions: actual built Assistant; synthetic local account and two simulated participants, no real model.')

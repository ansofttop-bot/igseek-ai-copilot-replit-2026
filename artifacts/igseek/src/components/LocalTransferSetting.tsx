import { useEffect, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import { readLocalCollection, getDeletedDocIds } from "@/lib/firebase-service";
import { readThreads, legacyThreadId } from "@/lib/assistant-threads";
import { buildTransferContext, collectTransferEntries, commitTransfer, openTransfer, previewTransfer, sealTransfer, transferLabel, transferReadable, TRANSFER_MAX_TEXT, type TransferEntry, type TransferPreview, validOwner } from "@/lib/local-transfer";
import { saveChatFile } from "@/lib/save-chat-file";

const inputClass = "w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-base";
const buttonClass = "min-h-11 rounded-lg border border-border px-3 py-2 text-sm font-medium disabled:opacity-50";
export function LocalTransferSetting({owner,ru}:{owner:string;ru:boolean}){
 const l=(r:string,en:string)=>ru?r:en;
 const [expanded,setExpanded]=useState(false),[mode,setMode]=useState<"export"|"import">("export");
 const [entries,setEntries]=useState<TransferEntry[]>([]),[selected,setSelected]=useState<number[]>([]),[reviewed,setReviewed]=useState<number[]>([]);
 const [password,setPassword]=useState(""),[text,setText]=useState(""),[preview,setPreview]=useState<TransferPreview[]>([]),[notice,setNotice]=useState("");
 const [busy,setBusy]=useState(false),[readyFile,setReadyFile]=useState(false);
 const mounted=useRef(true),epoch=useRef(0);
 const encryptedOutput=useRef<HTMLTextAreaElement>(null);
 const current=(op?:number)=>mounted.current&&validOwner(owner)&&auth.currentUser?.uid===owner&&(op===undefined||op===epoch.current);
 const reset=()=>{
  epoch.current++;setEntries([]);setSelected([]);setReviewed([]);setPassword("");setText("");setPreview([]);setNotice("");setReadyFile(false);setBusy(false);
 };
 useEffect(()=>{
  mounted.current=true;
  const stop=auth.onAuthStateChanged(u=>{if(u?.uid!==owner){reset();setExpanded(false);}});
  return()=>{mounted.current=false;epoch.current++;stop();};
 },[owner]);
 const context=(op?:number)=>{
  if(!current(op))throw Error("owner");
  return buildTransferContext(owner,window.localStorage,()=>current(op),{
   chats:readLocalCollection("chats"),messages:readLocalCollection("chat_messages"),
   deletedChats:getDeletedDocIds("chats"),deletedMessages:getDeletedDocIds("chat_messages"),
   threads:[legacyThreadId(owner),...readThreads(owner).threads.map(t=>t.id)].filter((v,i,a)=>a.indexOf(v)===i)
  });
 };
 const err=(e:unknown)=>{let code=e instanceof Error?e.message:"";setNotice(code==="owner"?l("Для переноса нужен тот же подтверждённый аккаунт IGseek.","Sign in to the same verified IGseek account."):code==="password"?l("Пароль должен содержать от 12 до 128 символов.","Use a 12–128 character password."):code==="size"?l("Набор слишком большой. Выберите меньше записей и создайте несколько пакетов.","Too much data. Select fewer entries and make separate packages."):code==="changed"?l("Локальные данные изменились. Обновите список.","Local data changed. Refresh the list."):code==="decrypt"?l("Неверный пароль или пакет повреждён.","Incorrect password or damaged package."):code==="locks"?l("Этот браузер не поддерживает безопасное восстановление. Используйте новое приложение или современный браузер.","This browser cannot safely restore. Use the new app or a modern browser."):l("Пакет не прочитан или сохранение недоступно. Исходные данные не изменены.","The package cannot be read or saved. Original data was not modified."));};
 function inventory(){
   epoch.current++;setEntries([]);setSelected([]);setText("");setReadyFile(false);setReviewed([]);
   try{
    const found=collectTransferEntries(context());
    setEntries(found.entries);setSelected([]);
    setNotice(l("Доступных записей: ","Available entries: ")+found.entries.length+(found.skipped?l(" · неподходящих/слишком больших: "," · invalid/oversized: ")+found.skipped:"")+(found.limited?l(" · показана только первая часть списка."," · only the first part is shown."):""));
   }catch(e){err(e);}
 }
 function switchMode(next:"export"|"import"){reset();setMode(next);if(next==="export")inventory();}
 function select(i:number){setSelected(s=>s.includes(i)?s.filter(n=>n!==i):[...s,i]);}
 function review(i:number){setReviewed(s=>s.includes(i)?s:[...s,i]);}
 function replacePackage(raw:string){epoch.current++;setBusy(false);setText(raw);setPreview([]);setReviewed([]);setSelected([]);setNotice("");}
 const begin=()=>{const op=++epoch.current;setBusy(true);setNotice("");return op;};
 const finish=(op:number)=>{if(current(op))setBusy(false);};
 async function exportData(){
   const op=begin();setText("");setReadyFile(false);
   try {
    const encoded=await sealTransfer(context(op),selected.map(i=>entries[i]),password);
    if(!current(op))return;setText(encoded);setPassword("");setReadyFile(true);
    setNotice(l("Пакет зашифрован. Скопируйте или сохраните его. Исходные записи остаются на месте.","Package encrypted. Copy or save it. Original data remains unchanged."));
   }catch(e){if(current(op))err(e);}finally{finish(op);}
 }
 async function inspect(){
   const op=begin();setPreview([]);setSelected([]);setReviewed([]);
   try{
    const values=await openTransfer(context(op),text,password);
    if(!current(op))return;const p=previewTransfer(context(op),values);setPreview(p);
    setNotice(l("Это переносимая копия, не восстановленная история. Откройте содержимое записи. Восстановление возможно только для отмеченных Развилок с точной исходной карточкой.","This is a portable copy, not restored history. Inspect each record. Only selected Decision rewind records with a matching original card can be restored."));
    setPassword("");
   }catch(e){if(current(op))err(e);}finally{finish(op);}
 }
 async function restore(){
   const op=begin();
   try{
    const result=await commitTransfer(context(op),selected.map(i=>preview[i].entry),()=>context(op));
    if(!current(op))return;
    setPreview(previewTransfer(context(op),preview.map(row=>row.entry)));setSelected([]);
    setNotice(l("Развилок добавлено и прочитано обратно: ","Decision rewind records added and read back: ")+result.added+
      l(" · уже было: "," · already present: ")+result.present+l(" · пропущено: "," · skipped: ")+result.skipped+l(" · не сохранено: "," · not saved: ")+result.failed+
      l(". Закройте и заново откройте соответствующий диалог (при необходимости перезапустите новое приложение) и проверьте данные. Остальные записи доступны только для чтения. Не удаляйте старый APK.",". Close and reopen the corresponding chat (restart the new app if needed) and verify the data. Other records remain read-only. Keep the old app."));
   }catch(e){if(current(op))err(e);}finally{finish(op);}
 }
 async function chooseFile(file:File){
  const op=begin();setText("");setPreview([]);setReviewed([]);setSelected([]);
  try{
   if(file.size>TRANSFER_MAX_TEXT)throw Error("size");
   const raw=await file.text();if(!current(op))return;
   if(raw.length>TRANSFER_MAX_TEXT)throw Error("size");setText(raw);
  }catch(e){if(current(op))err(e);}finally{finish(op);}
 }
 async function copy(raw:string,encrypted:boolean){
  if(!current())return;const op=epoch.current;
  try{await navigator.clipboard.writeText(raw);if(current(op))setNotice(encrypted?l("Зашифрованный пакет скопирован.","Encrypted package copied."):l("Обычный текст скопирован. Не вставляйте личное в чужие чаты.","Plain text copied. Keep private data out of other chats."));}
  catch{
   if(!current(op))return;
   if(encrypted){
    // Older Android WebViews have neither navigator.clipboard nor Web Share.
    // Keep the entire ciphertext visible/selectable for native manual copying.
    const output=encryptedOutput.current;
    let selected=false;
    try{
     if(output&&output.value===raw){
      try{output.focus({preventScroll:true});}catch{output.focus();}
      output.select();
      selected=output.selectionStart===0&&output.selectionEnd===output.value.length;
     }
    }catch{/* Leave the manual-selection instruction visible. */}
    setNotice(selected?l("Зашифрованный пакет выделен. Скопируйте его через системное меню.","Encrypted package selected. Copy it using the system menu."):l("Выделите текст пакета и скопируйте через системное меню.","Select the package text and copy using the system menu."));
   }else setNotice(l("Выделите нужный текст и скопируйте через системное меню.","Select the text and copy using the system menu."));
  }
 }
 async function save(){
  if(!current())return;const op=epoch.current;
  try{const result=await saveChatFile(new File([text],"igseek-local.igseek-transfer",{type:"text/plain"}));
   if(current(op))setNotice(result==="started"?l("Проверьте, что файл действительно сохранён на устройстве.","Check that the file was actually saved on your device."):l("Сохранение не подтверждено. Используйте ручное копирование.","Save not confirmed. Use manual copying."));
  }catch(e){if(current(op))err(e);}
 }
 const status=(s:TransferPreview["status"])=>s==="ready"?l("Развилку можно восстановить","Decision rewind ready to restore"):s==="portable"?l("Копия только для чтения","Read-only copy"):s==="present"?l("Такая запись уже есть","Same record already present"):s==="conflict"?l("Есть другая версия. Только чтение, не заменяем.","Different version. Read-only; not overwritten."):s==="missing"?l("Нет исходного диалога или карточки. Копию можно прочитать, но не восстановить.","Source chat or card is missing. Read the copy; it cannot be restored."):l("Не поддерживается","Unsupported");
 const record=(e:TransferEntry,i:number,p?:TransferPreview)=><div key={i} className="space-y-1 py-2 border-b border-border/50">
  <details onToggle={event=>{if(event.currentTarget.open)review(i);}}>
   <summary className="cursor-pointer min-h-11 text-sm font-medium break-words">{transferLabel(e,ru)}<span className="block text-xs text-muted-foreground">{p?status(p.status):l("Открыть полное содержимое перед выбором","Inspect full contents before selecting")}</span></summary>
   <textarea readOnly rows={5} spellCheck={false} aria-label={l("Полное содержимое записи","Full record contents")} className={inputClass+" break-all"} value={transferReadable(e)} onFocus={event=>event.target.select()}/>
   {p&&<button type="button" className={buttonClass} onClick={()=>void copy(transferReadable(e),false)}>{l("Копировать обычный текст","Copy plain text")}</button>}
  </details>
  {(!p||p.status==="ready")&&<label className="flex items-start gap-2 min-h-11 text-sm">
   <input type="checkbox" className="mt-1 shrink-0" checked={selected.includes(i)} disabled={busy||!reviewed.includes(i)} onChange={()=>select(i)}/>
   <span>{p?l("Восстановить эту Развилку","Restore this Decision rewind"):l("Включить эту запись в пакет","Include this record in package")}</span>
  </label>}
 </div>;
 if(!validOwner(owner))return null;
 return <section className="rounded-xl border border-border/70 bg-background/40 p-3 space-y-3 break-words" data-testid="local-transfer">
  <button type="button" className="w-full text-start min-h-11 flex flex-col justify-center" aria-expanded={expanded} disabled={busy} onClick={()=>{if(expanded){reset();setExpanded(false);}else{setExpanded(true);inventory();}}}>
   <span className="text-sm font-medium">{l("Перенос между версиями","Transfer between versions")}</span>
   <span className="text-xs text-muted-foreground">{l("Локальные данные · без удаления старого приложения","Local data · keep the old app")}</span>
  </button>
  {expanded&&<div className="space-y-3">
   <p className="text-sm text-muted-foreground">{l("Заново войдите в тот же аккаунт в новом приложении. Закройте другие окна IGseek перед восстановлением. Не удаляйте старое. После перезапуска нового приложения сравните облачную историю. Файлы, память, несинхронизированные тексты диалогов, несохранённые данные, биометрия, вход и системные настройки этим способом не переносятся. Только Развилки с точной исходной карточкой можно восстановить; остальные выбранные записи — читаемые копии (черновики и имя можно скопировать вручную). Проверьте полное содержимое и не включайте записи с личными ключами или паролями.","Sign in separately to the same account in the new app. Close other IGseek windows before restoration. Keep the old app. After restarting the new app, compare cloud history. Files, memory, unsynced chat text, unsaved data, biometrics, sign-in state and system settings aren't transferred this way. Only Decision rewind records with an exact original card can be restored; other selected records are readable copies (drafts and names can be copied manually). Inspect the full contents and exclude personal keys or passwords.")}</p>
   <div role="group" aria-label={l("Способ переноса","Transfer mode")} className="grid grid-cols-2 gap-2">
    <button className={buttonClass} type="button" aria-pressed={mode==="export"} disabled={busy} onClick={()=>switchMode("export")}>{l("Создать пакет","Export")}</button>
    <button className={buttonClass} type="button" aria-pressed={mode==="import"} disabled={busy} onClick={()=>switchMode("import")}>{l("Принять пакет","Import")}</button>
   </div>
   {mode==="export"?<>
    <button type="button" className={buttonClass} disabled={busy} onClick={inventory}>{l("Обновить список","Refresh list")}</button>
    <div className="space-y-2" role="group" aria-label={l("Выберите данные","Choose data")}>
     {!entries.length&&<p className="text-sm text-muted-foreground">{l("Нет подходящих сохранённых записей.","No eligible saved entries.")}</p>}
     {entries.map((e,i)=>record(e,i))}
    </div>
   </>:<>
    <label className="block text-sm">{l("Зашифрованный пакет","Encrypted package")}<textarea rows={4} className={inputClass+" break-all"} value={text} maxLength={TRANSFER_MAX_TEXT} disabled={busy} onChange={e=>replacePackage(e.target.value)} autoComplete="off" spellCheck={false} data-testid="local-transfer-input"/></label>
    <label className="block text-sm">{l("Или открыть файл пакета","Or open package file")}<input className="block w-full text-sm" type="file" accept=".igseek-transfer,.txt,text/plain" disabled={busy} onChange={e=>{
     const file=e.target.files?.[0];e.target.value="";if(file)void chooseFile(file);
    }}/></label>
   </>}
   <label className="block text-sm">{mode==="export"?l("Отдельный пароль шифрования","Separate encryption password"):l("Пароль этого пакета","Package password")}
    <input type="password" className={inputClass} value={password} autoComplete="new-password" maxLength={128} disabled={busy} onChange={e=>setPassword(e.target.value)} data-testid="local-transfer-password"/>
    <span className="text-xs text-muted-foreground">{l("12–128 символов. Не используйте пароль аккаунта. Сохраните его отдельно от пакета.","12–128 characters. Do not reuse your account password. Keep it separate from the package.")}</span>
   </label>
   <button type="button" className={buttonClass+" w-full"} data-testid="local-transfer-action" disabled={busy||password.length<12||(mode==="export"?!selected.length:!text.trim())}
    onClick={()=>void(mode==="export"?exportData():inspect())}>{busy?l("Выполняется…","Working…"):mode==="export"?l("Зашифровать выбранное","Encrypt selected data"):l("Проверить пакет","Review package")}</button>
   {mode==="export"&&readyFile&&text&&<>
    <label className="block text-sm">{l("Зашифрованный текст. Можно выделить и скопировать вручную.","Encrypted text. You can select and copy it manually.")}
     <textarea ref={encryptedOutput} readOnly rows={4} spellCheck={false} autoComplete="off" className={inputClass+" break-all"} value={text} data-testid="local-transfer-output" onFocus={e=>e.target.select()}/>
    </label>
    <div className="grid grid-cols-2 gap-2">
     <button type="button" className={buttonClass} onClick={()=>void copy(text,true)}>{l("Копировать","Copy")}</button>
     <button type="button" className={buttonClass} onClick={()=>void save()}>{l("Сохранить файл","Save file")}</button>
    </div>
   </>}
   {mode==="import"&&preview.length>0&&<>
    <p className="text-xs text-muted-foreground">{l("Это копия, не восстановленная история. Незашифрованное содержимое не сохраняется автоматически.","This is a copy, not restored history. Plaintext is not automatically stored.")}</p>
    <div className="space-y-2" role="group" aria-label={l("Результат проверки","Transfer preview")}>
     {preview.map((p,i)=>record(p.entry,i,p))}
    </div>
    <button type="button" className={buttonClass+" w-full"} disabled={busy||!selected.length} data-testid="local-transfer-commit" onClick={()=>void restore()}>{l("Восстановить выбранные Развилки","Restore selected Decision rewind records")}</button>
    <button type="button" className={buttonClass+" w-full"} onClick={()=>void save()}>{l("Сохранить зашифрованную копию","Save encrypted copy")}</button>
   </>}
   {notice&&<p className="text-sm break-words" role="status" aria-live="polite" data-testid="local-transfer-status">{notice}</p>}
  </div>}
 </section>;
}

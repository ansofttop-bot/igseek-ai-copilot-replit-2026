// A reload restores only the thread explicitly opened in this browser tab.
// A fresh tab and an explicit new chat remain blank; another account cannot
// reuse an earlier owner's selected conversation.
const KEY="igseek:active-chat-session:v1";
const valid=(value:unknown):value is string=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
export function readActiveChatSession(storage:Pick<Storage,"getItem">,owner:string):string|null{
 try{const item=JSON.parse(storage.getItem(KEY)||"null");return item?.owner===owner&&valid(item.chatId)?item.chatId:null;}catch{return null;}
}
export function writeActiveChatSession(storage:Pick<Storage,"setItem"|"removeItem">,owner:string,chatId:string|null){
 try{if(!owner||!chatId||!valid(chatId)){storage.removeItem(KEY);return;}storage.setItem(KEY,JSON.stringify({owner,chatId}));}catch{}
}

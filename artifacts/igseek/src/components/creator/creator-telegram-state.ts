/** Validates only the public status contract; no credential or destination ID is returned. */
import type {LangCode} from "@/lib/i18n";
export type TelegramKind = "idea"|"post";
export type TelegramReason = "telegram_not_configured"|"telegram_storage_unavailable"|"telegram_auth_invalid"|
  "telegram_destination_unavailable"|"telegram_permission_missing"|"telegram_check_unavailable"|"creator_forbidden";
const reasons: readonly TelegramReason[] = ["telegram_not_configured","telegram_storage_unavailable","telegram_auth_invalid",
  "telegram_destination_unavailable","telegram_permission_missing","telegram_check_unavailable","creator_forbidden"];
export const telegramReason = (code: unknown): TelegramReason|null =>
  typeof code==="string"&&reasons.includes(code as TelegramReason)?code as TelegramReason:null;
export type TelegramConnection = {available:true;destinationLabel:string;destinationType:"private"|"channel"}|
  {available:false;reason:TelegramReason};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const unavailable=(reason:TelegramReason="telegram_check_unavailable"):TelegramConnection=>({available:false,reason});
export function readTelegramConnection(value:unknown,kind:TelegramKind):TelegramConnection {
  const v=record(value),type=kind==="idea"?"private":"channel";
  if(v.available!==true)return unavailable(telegramReason(v.reason)??undefined);
  if(v.destinationType!==type||v.verification!==(kind==="idea"?"private_chat_verified":"channel_posting_verified")||
    typeof v.destinationLabel!=="string"||!v.destinationLabel.trim()||v.destinationLabel.length>300)return unavailable();
  return {available:true,destinationLabel:v.destinationLabel,destinationType:type};
}
export function readTelegramReceiptId(value:unknown):string|null {
  if(typeof value==="number"&&Number.isSafeInteger(value)&&value>0)return String(value);
  return typeof value==="string"&&/^[1-9][0-9]{0,20}$/.test(value)?value:null;
}
export type TelegramPublication = {state:"sent";messageId:string}|{state:"sending"|"unconfirmed"|"rejected"};
export function readTelegramPublication(value:unknown):TelegramPublication|null {
  const p=record(value).publication;
  if(p===undefined||p===null)return null;
  const v=record(p);
  if(v.state==="sent"){const messageId=readTelegramReceiptId(v.messageId);return messageId?{state:"sent",messageId}:{state:"unconfirmed"};}
  if(v.state==="sending"||v.state==="rejected"||v.state==="unconfirmed")return {state:v.state};
  return {state:"unconfirmed"};
}
const en={
  checking:"Checking Telegram…",recheck:"Check connection",channel:"Channel posting access verified",
  private:"Private chat verified; delivery still requires confirmation and a receipt.",connect:"The project owner must configure Telegram on the server. No keys are needed in this cabinet.",
  storage:"Telegram delivery storage is unavailable. The project owner must restore it.",
  auth:"Telegram could not authenticate the bot. Ask the project owner to check the server integration.",
  destination:"The configured Telegram destination is unavailable. Ask the project owner to check that the bot has access to the intended destination.",
  permissionChannel:"The bot is missing permission to post in the official channel. Ask the owner to grant that permission.",
  permissionPrivate:"The bot cannot access the private recipient. Ask the recipient to open its Telegram chat and start the bot.",
  unknown:"Telegram access could not be verified. Check again; nothing can be sent until verification succeeds.",
  forbidden:"Your account does not have Telegram sending permission.",
  rejected:"Telegram did not accept the message. Check the connection and review a fresh preview before trying again.",
  status:"Check delivery status",saved:"Draft saved",draft:"Write or edit the exact Telegram message",direct:"Save your text and review the exact message and recipient. Nothing is sent from the chat or draft editor.",
  conversations:"Co-owner conversations",workflows:"Co-owner workflows",
};
type Copy=typeof en;
export const telegramStatusCopy:Record<LangCode,Copy>={
  en,
  ru:{checking:"Проверяем Telegram…",recheck:"Проверить подключение",channel:"Право публикации в канале проверено",
    private:"Личный чат проверен. Фактическая отправка подтверждается только квитанцией.",connect:"Владелец проекта должен подключить Telegram на сервере. Вводить ключи в кабинете не нужно.",
    storage:"Хранилище отправок Telegram недоступно. Владелец проекта должен восстановить его работу.",
    auth:"Telegram не подтвердил авторизацию бота. Попросите владельца проверить серверное подключение.",
    destination:"Указанный в настройках получатель Telegram недоступен. Попросите владельца проверить доступ бота к нужному чату.",
    permissionChannel:"У бота нет права публиковать в официальном канале. Попросите владельца выдать это право.",
    permissionPrivate:"Бот не имеет доступа к личному чату. Попросите получателя открыть чат с ботом и запустить его.",
    unknown:"Не удалось проверить доступ к Telegram. Повторите проверку: отправка недоступна до её успешного завершения.",
    forbidden:"У вашего аккаунта нет права на отправку в Telegram.",rejected:"Telegram отклонил сообщение. Проверьте подключение и подготовьте новый предпросмотр перед повторной попыткой.",
    status:"Проверить статус отправки",saved:"Черновик сохранён",draft:"Напишите или отредактируйте точный текст сообщения",direct:"Сохраните текст и проверьте сообщение и получателя. Ни чат, ни редактор черновика не отправляют сообщения.",
    conversations:"Диалоги совладельца",workflows:"Разделы совладельца"},
  es:{checking:"Comprobando Telegram…",recheck:"Comprobar conexión",channel:"Permiso de publicación en el canal verificado",
    private:"Chat privado verificado. La entrega requiere confirmación y un recibo.",connect:"El propietario debe configurar Telegram en el servidor. No introduzcas claves en este espacio.",
    storage:"El almacenamiento de envíos de Telegram no está disponible. Debe restaurarlo el propietario.",
    auth:"Telegram no pudo autenticar al bot. Pide al propietario que compruebe la integración.",
    destination:"El destino configurado no está disponible. Pide al propietario que compruebe el acceso del bot.",
    permissionChannel:"El bot no tiene permiso para publicar en el canal. Pide al propietario que se lo conceda.",
    permissionPrivate:"El bot no puede acceder al chat privado. Pide al destinatario que abra el chat e inicie el bot.",
    unknown:"No se pudo verificar el acceso a Telegram. Compruébalo de nuevo; no es posible enviar hasta verificarlo.",
    forbidden:"Tu cuenta no tiene permiso para enviar a Telegram.",rejected:"Telegram rechazó el mensaje. Comprueba la conexión y revisa una nueva vista previa antes de reintentar.",
    status:"Comprobar estado del envío",saved:"Borrador guardado",draft:"Escribe o edita el texto exacto",direct:"Guarda el texto y revisa el mensaje y el destinatario. Ni el chat ni el borrador realizan envíos.",
    conversations:"Conversaciones del copropietario",workflows:"Secciones del copropietario"},
  fr:{checking:"Vérification de Telegram…",recheck:"Vérifier la connexion",channel:"Droit de publication dans la chaîne vérifié",
    private:"Discussion privée vérifiée. L’envoi nécessite confirmation et reçu.",connect:"Le propriétaire doit configurer Telegram sur le serveur. Aucune clé à saisir ici.",
    storage:"Le stockage des envois Telegram est indisponible. Le propriétaire doit le rétablir.",
    auth:"Telegram n’a pas pu authentifier le bot. Demandez au propriétaire de vérifier l’intégration.",
    destination:"La destination configurée est indisponible. Demandez au propriétaire de vérifier l’accès du bot.",
    permissionChannel:"Le bot ne peut pas publier dans la chaîne. Demandez au propriétaire de lui accorder ce droit.",
    permissionPrivate:"Le bot ne peut pas accéder à la discussion privée. Demandez au destinataire d’ouvrir la discussion et de démarrer le bot.",
    unknown:"Impossible de vérifier l’accès à Telegram. Réessayez ; aucun envoi avant vérification.",
    forbidden:"Votre compte n’a pas l’autorisation d’envoyer sur Telegram.",rejected:"Telegram a rejeté le message. Vérifiez la connexion et préparez un nouvel aperçu avant de réessayer.",
    status:"Vérifier l’état de l’envoi",saved:"Brouillon enregistré",draft:"Rédigez ou modifiez le texte exact",direct:"Enregistrez le texte et vérifiez le message et le destinataire. Ni la discussion ni le brouillon n’effectuent d’envoi.",
    conversations:"Discussions du copropriétaire",workflows:"Sections du copropriétaire"},
  ar:{checking:"جارٍ التحقق من تيليغرام…",recheck:"تحقق من الاتصال",channel:"تم التحقق من إذن النشر في القناة",
    private:"تم التحقق من الدردشة الخاصة. يتطلب التسليم تأكيدًا وإيصالًا.",connect:"على مالك المشروع إعداد تيليغرام على الخادم. لا حاجة إلى إدخال مفاتيح هنا.",
    storage:"تخزين عمليات إرسال تيليغرام غير متاح. على المالك استعادته.",
    auth:"تعذرت مصادقة البوت في تيليغرام. اطلب من المالك التحقق من الربط.",
    destination:"الوجهة المحددة غير متاحة. اطلب من المالك التحقق من وصول البوت.",
    permissionChannel:"لا يملك البوت إذن النشر في القناة. اطلب من المالك منحه الإذن.",
    permissionPrivate:"لا يستطيع البوت الوصول إلى الدردشة الخاصة. اطلب من المستلم فتح الدردشة وتشغيل البوت.",
    unknown:"تعذر التحقق من الوصول إلى تيليغرام. أعد التحقق؛ لا يمكن الإرسال قبل نجاحه.",
    forbidden:"حسابك لا يملك إذن الإرسال إلى تيليغرام.",rejected:"رفض تيليغرام الرسالة. تحقق من الاتصال وراجع معاينة جديدة قبل إعادة المحاولة.",
    status:"تحقق من حالة الإرسال",saved:"تم حفظ المسودة",draft:"اكتب النص الدقيق أو حرّره",direct:"احفظ النص وراجع الرسالة والمستلم. لا تُرسل الدردشة أو المسودة أي رسائل.",
    conversations:"محادثات المالك المشارك",workflows:"أقسام المالك المشارك"},
};
export function connectionText(lang:LangCode,kind:TelegramKind,connection:TelegramConnection):string{
  const c=telegramStatusCopy[lang];
  if(connection.available)return kind==="idea"?c.private:c.channel;
  switch(connection.reason){
    case "telegram_not_configured":return c.connect;
    case "telegram_storage_unavailable":return c.storage;
    case "telegram_auth_invalid":return c.auth;
    case "telegram_destination_unavailable":return c.destination;
    case "telegram_permission_missing":return kind==="idea"?c.permissionPrivate:c.permissionChannel;
    case "creator_forbidden":return c.forbidden;
    default:return c.unknown;
  }
}

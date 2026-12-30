import type {LangCode} from "@/lib/i18n";
import type {CreatorChatKind} from "@/lib/creator-chat-contract";
export type WorkflowPollDraft={type:"poll";delivery:"optional"|"required"|"notice";kind:"choice"|"text";title:string;options:string[]};
export type WorkflowProposal={type:"telegram";kind:"idea"|"post";text:string}|WorkflowPollDraft;
export const workflowRecord=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
/** Only the server's typed assistant proposal may prefill a draft. Never turn prose into an outgoing message. */
export function readWorkflowProposal(message:unknown,lane:CreatorChatKind):WorkflowProposal|null{
 const m=workflowRecord(message);
 if(m.role!=="assistant")return null;
 const p=workflowRecord(m.proposal);
 if(p.type==="telegram"&&p.kind===lane&&(lane==="idea"||lane==="post")&&typeof p.text==="string"&&p.text.trim()&&p.text.length<=4000)
   return {type:"telegram",kind:lane,text:p.text};
 if(p.type!=="poll"||lane!=="poll"||!["optional","required","notice"].includes(String(p.delivery))||
   (p.kind!=="choice"&&p.kind!=="text")||typeof p.title!=="string"||!p.title.trim()||p.title.length>280||
   !Array.isArray(p.options)||!p.options.every(o=>typeof o==="string"&&o.trim()&&o.length<=120))return null;
 const options=p.options.map(o=>o.trim()) as string[];
 if(p.kind==="choice"&&(p.delivery==="notice"||options.length<2||options.length>8||new Set(options.map(o=>o.toLowerCase())).size!==options.length))return null;
 if(p.kind==="text"&&options.length!==0)return null;
 return {type:"poll",delivery:p.delivery as WorkflowPollDraft["delivery"],kind:p.kind,title:p.title,options};
}
export type WorkflowAction={kind:CreatorChatKind;state:"pending"|"sent"|"published"|"rejected"|"unconfirmed"|"drafted";operationId:string;messageId?:number;pollId?:string};
/** A successful UI receipt requires a server action for the correct lane and a valid identifier. */
export function readWorkflowAction(message:unknown,lane:CreatorChatKind):WorkflowAction|null {
 const m=workflowRecord(message);
 if(m.role!=="assistant"||m.action===undefined)return null;
 const a=workflowRecord(m.action),op=typeof a.operationId==="string"&&a.operationId.trim()&&a.operationId.length<=200?a.operationId:"";
 const uncertain:WorkflowAction={kind:lane,state:"unconfirmed",operationId:op};
 if(a.kind!==lane||!op)return uncertain;
 if(a.state==="sent")return lane!=="poll"&&typeof a.messageId==="number"&&Number.isSafeInteger(a.messageId)&&a.messageId>0?
   {kind:lane,state:"sent",operationId:op,messageId:a.messageId}:uncertain;
 if(a.state==="published")return lane==="poll"&&typeof a.pollId==="string"&&a.pollId.trim()&&a.pollId.length<=200?
   {kind:lane,state:"published",operationId:op,pollId:a.pollId}:uncertain;
 if(a.state==="pending"||a.state==="rejected"||a.state==="unconfirmed"||a.state==="drafted")
   return {kind:lane,state:a.state,operationId:op};
 return uncertain;
}
const en={
 title:{idea:"Private message",post:"Channel post",poll:"Poll or announcement"},
 placeholder:{idea:"Send: Hello!",post:"Publish: Project update",poll:"Create poll: Question? | Yes | No"},exampleLabel:"Example",pollExamples:["Create free-text poll: What should we improve?","Create announcement: Update available"],
 hint:{idea:"An explicit send command delivers the exact requested message to the verified owner. Ask to prepare a draft when you want to review first.",
 post:"An explicit publish command posts the requested text to the verified channel. Ask to prepare a draft to review it first.",
 poll:"An explicit publish command creates a poll or announcement when all required details are provided. Ask to prepare a draft to edit it first."},
 execute:"Run command",manual:"Edit manually",status:"Check status",statusCommand:"Does it work?",preparing:"Working…",reply:"Latest result",
 history:"Conversation history",draftOnly:"Prepared draft · not sent",pollDraft:"Prepared poll · not published",pollReady:"Poll service available",
 pollUnavailable:"Poll service unavailable",pollChecking:"Checking poll service…",review:"Review draft",cancelEdit:"Hide editor",
 command:"Command",draftFallback:"Compose or edit the exact content below. Saving a draft does not publish it.",result:"Action result",
 sent:"Telegram delivery confirmed",published:"Poll published",uncertain:"Delivery not confirmed",rejected:"Action not completed",messageId:"Message ID",pollId:"Poll ID",copy:"Copy text",unknownCommand:"The command outcome is unknown. Refresh the conversation before sending again.",guidance:"Assistant reply · no delivery receipt",manualPoll:"Create or edit manually",pollManagement:"Manage polls",pollNotice:"Announcement",pollOptional:"Optional survey",pollRequired:"Required survey",pollRequire:"Require an answer",pollNoticeHint:"Shown once to each account at its next sign-in.",pollSurveyHint:"Only one survey can be active alongside announcements.",pollNoticeText:"Announcement text",pollNoticeConfirm:"Show this announcement to everyone at next sign-in?",pollNoticeClose:"Stop showing this announcement?",
};
type Copy=typeof en;
export const workflowCopy:Record<LangCode,Copy>={
 en,
 ru:{title:{idea:"Личное сообщение",post:"Пост в канал",poll:"Опрос или уведомление"},
 placeholder:{idea:"Отправь: Привет!",post:"Опубликуй: Новость проекта",poll:"Создай опрос: Вопрос? | Да | Нет"},exampleLabel:"Пример",pollExamples:["Создай опрос со свободным ответом: Что улучшить?","Создай уведомление: Обновление доступно"],
 hint:{idea:"Явная команда отправит указанный текст проверенному получателю. Если хотите сначала проверить текст, попросите подготовить черновик.",post:"Явная команда опубликует указанный текст в проверенном канале. Для предварительной проверки попросите подготовить черновик.",poll:"Явная команда опубликует опрос или уведомление, если указано всё необходимое. Чтобы сначала отредактировать, попросите черновик."},
 execute:"Выполнить команду",manual:"Редактировать вручную",status:"Проверить работу",statusCommand:"Работает?",preparing:"Выполняется…",reply:"Последний результат",
 history:"История диалога",draftOnly:"Черновик · не отправлен",pollDraft:"Черновик опроса · не опубликован",pollReady:"Сервис опросов доступен",pollUnavailable:"Сервис опросов недоступен",pollChecking:"Проверяем сервис опросов…",review:"Проверить черновик",cancelEdit:"Скрыть редактор",
 command:"Команда",draftFallback:"Введите или исправьте точный текст ниже. Сохранение черновика не публикует его.",result:"Результат действия",
 sent:"Отправка в Telegram подтверждена",published:"Опрос опубликован",uncertain:"Отправка не подтверждена",rejected:"Действие не выполнено",messageId:"ID сообщения",pollId:"ID опроса",copy:"Копировать текст",unknownCommand:"Результат команды неизвестен. Обновите диалог, прежде чем отправлять повторно.",guidance:"Ответ ассистента · без подтверждения отправки",manualPoll:"Создать или изменить вручную",pollManagement:"Управление опросами",pollNotice:"Уведомление",pollOptional:"Можно пропустить",pollRequired:"Обязательный опрос",pollRequire:"Обязательный ответ",pollNoticeHint:"При следующем входе каждый увидит сообщение один раз.",pollSurveyHint:"Одновременно доступен один опрос. Уведомления можно отправлять отдельно.",pollNoticeText:"Текст уведомления",pollNoticeConfirm:"Показать уведомление всем при следующем входе?",pollNoticeClose:"Прекратить показ этого уведомления?"},
 es:{title:{idea:"Mensaje privado",post:"Publicación en el canal",poll:"Encuesta o aviso"},
 placeholder:{idea:"Envía: ¡Hola!",post:"Publica: Novedades",poll:"Crea encuesta: ¿Pregunta? | Sí | No"},exampleLabel:"Ejemplo",pollExamples:["Crea encuesta de respuesta libre: ¿Qué podemos mejorar?","Crea aviso: Actualización disponible"],
 hint:{idea:"Una orden explícita envía el texto al destinatario verificado. Pide un borrador para revisarlo primero.",post:"Una orden explícita publica el texto en el canal verificado. Pide un borrador para revisarlo primero.",poll:"Una orden explícita publica la encuesta o aviso cuando contiene todos los datos. Pide un borrador para editarlo primero."},
 execute:"Ejecutar orden",manual:"Editar manualmente",status:"Comprobar estado",statusCommand:"¿Funciona?",preparing:"En curso…",reply:"Último resultado",history:"Historial de conversación",draftOnly:"Borrador preparado · sin enviar",pollDraft:"Encuesta en borrador · sin publicar",
 pollReady:"Servicio de encuestas disponible",pollUnavailable:"Servicio de encuestas no disponible",pollChecking:"Comprobando encuestas…",review:"Revisar borrador",cancelEdit:"Ocultar editor",command:"Orden",draftFallback:"Escribe o edita el contenido exacto. Guardar un borrador no lo publica.",result:"Resultado de la acción",sent:"Envío por Telegram confirmado",published:"Encuesta publicada",uncertain:"Envío no confirmado",rejected:"Acción no completada",messageId:"ID del mensaje",pollId:"ID de encuesta",copy:"Copiar texto",unknownCommand:"Se desconoce el resultado. Actualiza la conversación antes de repetir la orden.",guidance:"Respuesta del asistente · sin recibo de envío",manualPoll:"Crear o editar manualmente",pollManagement:"Gestionar encuestas",pollNotice:"Aviso",pollOptional:"Encuesta opcional",pollRequired:"Encuesta obligatoria",pollRequire:"Respuesta obligatoria",pollNoticeHint:"Cada cuenta lo verá una vez al iniciar sesión.",pollSurveyHint:"Solo puede haber una encuesta activa junto con los avisos.",pollNoticeText:"Texto del aviso",pollNoticeConfirm:"¿Mostrar este aviso a todos al iniciar sesión?",pollNoticeClose:"¿Dejar de mostrar este aviso?"},
 fr:{title:{idea:"Message privé",post:"Publication dans la chaîne",poll:"Sondage ou annonce"},
 placeholder:{idea:"Envoie : Bonjour !",post:"Publie : Actualité du projet",poll:"Crée sondage : Question ? | Oui | Non"},exampleLabel:"Exemple",pollExamples:["Crée sondage à réponse libre : Que faut-il améliorer ?","Crée annonce : Mise à jour disponible"],
 hint:{idea:"Une commande explicite envoie le texte au destinataire vérifié. Demandez un brouillon pour le vérifier d’abord.",post:"Une commande explicite publie le texte dans la chaîne vérifiée. Demandez un brouillon pour le vérifier d’abord.",poll:"Une commande explicite publie le sondage ou l’annonce si toutes les informations sont fournies. Demandez un brouillon pour le modifier."},
 execute:"Exécuter",manual:"Modifier manuellement",status:"Vérifier l’état",statusCommand:"Ça fonctionne ?",preparing:"En cours…",reply:"Dernier résultat",history:"Historique de la discussion",draftOnly:"Brouillon prêt · non envoyé",pollDraft:"Sondage préparé · non publié",
 pollReady:"Service de sondages disponible",pollUnavailable:"Service de sondages indisponible",pollChecking:"Vérification du service…",review:"Vérifier le brouillon",cancelEdit:"Masquer l’éditeur",command:"Commande",draftFallback:"Saisissez ou modifiez le contenu exact. Enregistrer un brouillon ne le publie pas.",result:"Résultat de l’action",sent:"Envoi Telegram confirmé",published:"Sondage publié",uncertain:"Envoi non confirmé",rejected:"Action non effectuée",messageId:"ID du message",pollId:"ID du sondage",copy:"Copier le texte",unknownCommand:"Le résultat est inconnu. Actualisez la discussion avant de répéter la commande.",guidance:"Réponse de l’assistant · sans reçu d’envoi",manualPoll:"Créer ou modifier manuellement",pollManagement:"Gérer les sondages",pollNotice:"Annonce",pollOptional:"Sondage facultatif",pollRequired:"Sondage obligatoire",pollRequire:"Réponse obligatoire",pollNoticeHint:"Chaque compte la verra une fois à la prochaine connexion.",pollSurveyHint:"Un seul sondage peut être actif avec les annonces.",pollNoticeText:"Texte de l’annonce",pollNoticeConfirm:"Afficher cette annonce à tous à la prochaine connexion ?",pollNoticeClose:"Arrêter d’afficher cette annonce ?"},
 ar:{title:{idea:"رسالة خاصة",post:"منشور في القناة",poll:"استطلاع أو إعلان"},
 placeholder:{idea:"أرسل: مرحبًا!",post:"انشر: تحديث المشروع",poll:"أنشئ استطلاع: السؤال؟ | نعم | لا"},exampleLabel:"مثال",pollExamples:["أنشئ استطلاع بإجابة حرة: ما الذي يجب تحسينه؟","أنشئ إشعار: التحديث متاح"],
 hint:{idea:"يرسل الأمر الصريح النص إلى المستلم الذي تم التحقق منه. اطلب مسودة للمراجعة أولًا.",post:"ينشر الأمر الصريح النص في القناة التي تم التحقق منها. اطلب مسودة للمراجعة أولًا.",poll:"ينشر الأمر الصريح الاستطلاع أو الإعلان عند توفر كل التفاصيل. اطلب مسودة لتحريرها أولًا."},
 execute:"تنفيذ الأمر",manual:"تحرير يدوي",status:"تحقق من الحالة",statusCommand:"هل يعمل؟",preparing:"جارٍ التنفيذ…",reply:"النتيجة الأخيرة",history:"سجل المحادثة",draftOnly:"مسودة جاهزة · لم تُرسل",pollDraft:"مسودة استطلاع · لم تُنشر",
 pollReady:"خدمة الاستطلاعات متاحة",pollUnavailable:"خدمة الاستطلاعات غير متاحة",pollChecking:"جارٍ التحقق من الخدمة…",review:"مراجعة المسودة",cancelEdit:"إخفاء المحرر",command:"الأمر",draftFallback:"اكتب المحتوى الدقيق أو حرّره. حفظ المسودة لا ينشرها.",result:"نتيجة الإجراء",sent:"تم تأكيد الإرسال عبر تيليغرام",published:"تم نشر الاستطلاع",uncertain:"لم يتم تأكيد الإرسال",rejected:"لم يكتمل الإجراء",messageId:"معرّف الرسالة",pollId:"معرّف الاستطلاع",copy:"نسخ النص",unknownCommand:"نتيجة الأمر غير معروفة. حدّث المحادثة قبل إرساله مجددًا.",guidance:"رد المساعد · لا يوجد إيصال إرسال",manualPoll:"إنشاء أو تحرير يدوي",pollManagement:"إدارة الاستطلاعات",pollNotice:"إعلان",pollOptional:"استطلاع اختياري",pollRequired:"استطلاع إلزامي",pollRequire:"إجابة إلزامية",pollNoticeHint:"سيظهر مرة واحدة لكل حساب في تسجيل الدخول التالي.",pollSurveyHint:"يمكن أن يكون استطلاع واحد نشطًا بجانب الإعلانات.",pollNoticeText:"نص الإعلان",pollNoticeConfirm:"هل تعرض هذا الإعلان للجميع عند تسجيل الدخول التالي؟",pollNoticeClose:"هل توقف عرض هذا الإعلان؟"},
};

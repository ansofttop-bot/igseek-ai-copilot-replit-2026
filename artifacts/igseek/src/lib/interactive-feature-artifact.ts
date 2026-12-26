import {LEARNING_QUIZ_LANGUAGE,LEARNING_QUIZ_PROMPT,parseLearningQuiz,verifyQuizSource} from './learning-quiz';
import {DOCUMENT_EDITOR_LANGUAGE,DOCUMENT_EDITOR_PROMPT,parseDocumentEditor} from './document-editor';
import {DOCUMENT_AUDIT_LANGUAGE,DOCUMENT_AUDIT_PROMPT,parseDocumentAudit,validateAuditEvidence} from './document-audit';
import {MICRO_TOOL_LANGUAGE,MICRO_TOOL_PROMPT,parseMicroTool} from './micro-tool';
import type {InteractiveFeature} from './interactive-feature-intent';
export const featurePrompts:Record<InteractiveFeature,string>={quiz:LEARNING_QUIZ_PROMPT,editor:DOCUMENT_EDITOR_PROMPT,audit:DOCUMENT_AUDIT_PROMPT,microtool:MICRO_TOOL_PROMPT};
export const featureActivities={quiz:'create_learning_quiz',editor:'edit_document',audit:'audit_document',microtool:'create_microtool'} as const;
export type FeatureEvidence={name:string;text:string;clipped:boolean};
/** Reserve these languages for completed validated receipts, not prose/fenced output. */
export function readInteractiveContent(language:string,content:string):string|null {
  const data=language===LEARNING_QUIZ_LANGUAGE?parseLearningQuiz(content):language===DOCUMENT_EDITOR_LANGUAGE?parseDocumentEditor(content):language===DOCUMENT_AUDIT_LANGUAGE?parseDocumentAudit(content):language===MICRO_TOOL_LANGUAGE?parseMicroTool(content):null;
  return data?JSON.stringify(data):null;
}
export function makeInteractiveArtifact(kind:InteractiveFeature,json:unknown,id:string,sources:readonly FeatureEvidence[],ru:boolean,photoCount=0){
  let data:unknown, title:string, language:string;
  const texts=sources.map(s=>s.text);
  switch(kind){
    case 'quiz': {const quiz=parseLearningQuiz(json);if(!quiz||(texts.length&&!photoCount&&!verifyQuizSource(quiz,texts))||(photoCount&&!quiz.questions.every(q=>q.evidence&&q.followUp.evidence)))return null;data=quiz;title=quiz.title;language=LEARNING_QUIZ_LANGUAGE;break;}
    case 'editor':{if(!texts.length||sources.some(s=>s.clipped))return null;const original=texts.join('\n\n');if(original.length>24_000)return null;const doc=parseDocumentEditor(json,original);if(!doc)return null;data=doc;title=doc.title;language=DOCUMENT_EDITOR_LANGUAGE;break;}
    case 'audit':{if(!texts.length)return null;const proposal=parseDocumentAudit(json);if(!proposal)return null;const marketIndices=sources.flatMap((s,i)=>i>0&&/(?:market|market.price|benchmark|рыночн|рынок|прайс|коммерческое предложение)/iu.test(s.name)?[i+1]:[]);data=validateAuditEvidence(proposal,texts,marketIndices);title=ru?'Аудит документа':'Document audit';language=DOCUMENT_AUDIT_LANGUAGE;break;}
    case 'microtool':{const widget=parseMicroTool(json);if(!widget)return null;data=widget;title=widget.title;language=MICRO_TOOL_LANGUAGE;break;}
  }
  return {id,title,language,content:JSON.stringify(data)};
}

/** No automatic inspection of unrelated history. Pasted document text needs a
 * clearly delimited excerpt or explicit attachment. */
export function addPastedDocumentSource(kind:InteractiveFeature,question:string,sources:readonly FeatureEvidence[]):FeatureEvidence[]{
  if(sources.length||!(kind==='editor'||kind==='audit'))return [...sources];
  const sep=question.match(/[:\n]/u);if(!sep||sep.index===undefined)return [];
  const text=question.slice(sep.index+1).trim();if(text.length<20)return [];
  return [{name:'User-provided text',text:text.slice(0,24_000),clipped:text.length>24_000}];
}
/** Only a completed provider JSON choice, not partial stream/tool calls or guessed code. */
export function decodeInteractiveCompletion(raw:string):unknown {
  if(typeof raw!=='string'||raw.length>220_000)return null;
  try {const response=JSON.parse(raw);const choice=response?.choices?.[0];if(choice?.finish_reason!=='stop'||choice.message?.tool_calls?.length||choice.message?.function_call||typeof choice.message?.content!=='string')return null;
    const text=choice.message.content.trim();const fenced=text.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);return JSON.parse(fenced?fenced[1]:text);
  }catch{return null;}
}

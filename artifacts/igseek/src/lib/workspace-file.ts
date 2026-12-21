/** Only inert, explicitly requested UTF-8 output; never open/execute it inline. */
export const WORKSPACE_FILE_EVENT = "workspace_file";
export const FILE_MAX_BYTES = 20 * 1024 * 1024;
export const FILE_CHUNK_BYTES = 48 * 1024;
export function isDocumentName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 160 &&
    /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_ ()-]*(?:\.[\p{L}\p{N}_ ()-]+)*\.(?:txt|csv|tsv|md|json|jsonl|ndjson|yaml|yml|log)$/iu.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(name) &&
    new TextEncoder().encode(name).length <= 180;
}

// Positive creation/handoff intent, not merely a filename in an input.
export function asksForDocumentOutput(request:string):boolean {
  const text=request.trim();
  if(/^(?:how (?:to|do i|can i)|what (?:is|are)|как (?:мне |самостоятельно )?(?:созда|собра|выгруз|сдела|прикреп|скача)|что такое)/i.test(text) ||
     /(?:^|\s)(?:не (?:надо|нужно|созда|генериру|прикреп|делай|присыл)|отмен|cancel\b|do not\s+(?:create|attach|generate|write)|don't\s+(?:create|attach|generate|write))/i.test(text)) return false;
  const action=/(?:сгенериру|созда[йт]|сдела[йт]|напиши|подготовь|собери|запиши|сохрани|сформиру|прикреп|пришли|скинь|выгрузи|отдай|дай\s|\b(?:generate|create|make|build|write|save|export|attach|give|send|produce)\b)/i;
  const target=/(?:\b(?:txt|csv|tsv|md|jsonl?|ndjson|yaml|yml|log)\b|текстов[а-яё]*\s+файл|(?:в|как)\s+файл|файлом|файл\s+с\s+(?:текст|данн)|\btext\s+file\b|\b(?:data|markdown)\s+file\b)/i;
  // Do not mistake an input document for a requested download.
  if(/(?:из|по)\s+(?:эт[а-яё]*\s+)?(?:файл|документ)|\bfrom (?:the |my |an? )?(?:file|document)|\b(?:using|from)\s+[^\s]+\.(?:txt|csv|md|json)\b/i.test(text) &&
     !/(?:в\s+(?:нов[а-яё]*\s+|текстов[а-яё]*\s+)?файл|as (?:a |an? new )?(?:text |markdown |csv |json )?file|output\s+[^\s]+\.)/i.test(text)) return false;
  return action.test(text) && target.test(text);
}

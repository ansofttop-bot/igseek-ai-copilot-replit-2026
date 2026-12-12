export type SseFrame = { event: string; data: string };
/** Incremental UTF-8 SSE parser. Event names never carry over to another frame. */
export class SseDecoder {
  private decoder = new TextDecoder();
  private buffer = "";
  private event = "message";
  private data: string[] = [];
  private size = 0;
  push(bytes?: Uint8Array, eof = false): SseFrame[] {
    this.buffer += bytes ? this.decoder.decode(bytes, {stream:true}) : "";
    if (eof) this.buffer += this.decoder.decode();
    const out: SseFrame[] = [];
    const dispatch = () => {
      if (this.data.length) out.push({event:this.event,data:this.data.join("\n")});
      this.event = "message"; this.data = []; this.size = 0;
    };
    const line = (value:string) => {
      if (!value) { dispatch(); return; }
      if (value.startsWith(":")) return;
      const i=value.indexOf(":"); const field=i<0?value:value.slice(0,i);
      const raw=i<0?"":value.slice(i+1).replace(/^ /,"");
      if (field==="event") this.event=raw || "message";
      if (field==="data") { this.size += raw.length; if(this.size>32_000_000) throw Error("SSE frame too large"); this.data.push(raw); }
    };
    let start=0;
    for(let i=0;i<this.buffer.length;i++){
      const c=this.buffer[i]; if(c!=="\r"&&c!=="\n") continue;
      if(c==="\r"&&i===this.buffer.length-1&&!eof) break;
      line(this.buffer.slice(start,i));
      if(c==="\r"&&this.buffer[i+1]==="\n") i++;
      start=i+1;
    }
    this.buffer=this.buffer.slice(start);
    if(this.buffer.length>32_000_000) throw Error("SSE line too large");
    if(eof){if(this.buffer) line(this.buffer); this.buffer=""; dispatch();}
    return out;
  }
}
export function readTextDelta(raw:string):string {
  const value=JSON.parse(raw);
  if(typeof value==="string") return value;
  if(typeof value?.text==="string") return value.text;
  if(typeof value?.delta==="string") return value.delta;
  return "";
}

// Look ahead once, not once per broken line. Only an available closing marker
// in this Markdown paragraph should suppress the existing malformed-bold repair.
function strongContinuations(lines: string[]): Uint8Array {
  const result=new Uint8Array(lines.length);
  let available=0;
  for(let i=lines.length-1;i>=0;i--){
    const line=lines[i];
    if(!line.trim()){available=0;continue;}
    const section=/^ {0,3}(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|(?:-\s*){3,}$|(?:\*\s*){3,}$|(?:_\s*){3,}$)/.test(line);
    if(available&&!section)result[i]=1;
    if(line.includes("**")){
      // The code span still counts as a visible character beside a delimiter.
      const visible=line.replace(/(`+[^`]*`+)/g,"X");
      const markers=Array.from(visible.matchAll(/(?<![\\*])\*\*(?!\*)/g));
      for(let j=markers.length-1;j>=0;j--){
        const pos=markers[j].index!;
        if(pos>0&&!/\s/.test(visible[pos-1]))available++;
        else if(available&&/\S/.test(visible[pos+2]||""))available--;
      }
    }
    if(section||/^ {0,3}(?:>|(?:[-*+]|\d{1,9}[.)])(?:\s|$))/.test(line))available=0;
  }
  return result;
}

/** Remove transport markers and repair obvious model Markdown, without changing the saved message or code. */
export function cleanAssistantMarkdown(text: string, { streaming = false }: { streaming?: boolean } = {}): string {
  let fence: { char: string; length: number } | null = null;
  let thinking = false;
  const lines = text.replace(/\r\n?/g,"\n").split("\n");
  const continuations = !streaming && lines.length>1 && text.includes("**") ? strongContinuations(lines) : undefined;
  return lines.map((line,lineIndex)=>{
    const mark=line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if(mark&&!thinking){
      if(!fence)fence={char:mark[1][0],length:mark[1].length};
      else if(fence.char===mark[1][0]&&mark[1].length>=fence.length&&/^\s*$/.test(line.slice(mark[0].length)))fence=null;
      return line;
    }
    if(fence)return line;
    // Keep literal code spans untouched.
    return line.split(/(`+[^`]*`+)/g).map((part,i)=>{
      if(i%2)return thinking?"":part;
      let out="";
      for(const token of part.split(/(<\/?think>|<\/?analysis>)/gi)){
        if(/^<(think|analysis)>$/i.test(token)){thinking=true;continue;}
        if(/^<\/(think|analysis)>$/i.test(token)){thinking=false;continue;}
        if(!thinking)out+=token;
      }
      const clean = out.replace(/\[\[PHOTO:[^\]\n]*(?:\]\]|$)/gi,"")
        .replace(/<\|(?:im_start|im_end|endoftext|assistant|system|user|eot_id|end_of_turn|start_header_id|end_header_id)\|>/gi,"")
        .replace(/<\/?(?:final|answer)>/gi,"")
        .replace(/^\s*\[IGSEEK SKILLS ACTIVE:[^\]]*\]\s*$/i,"")
        .replace(/^(#{1,6})(?=[\p{L}\p{N}*_])/u,"$1 ")
        // Models often put a space just inside one or both strong delimiters.
        // Only repair paired, simple delimiters; leave escaped markers, triples and code alone.
        .replace(/(?<![\\*])\*\*(?!\*)([^*\n]+?)(?<!\\)\*\*(?!\*)/g,(match,value:string,offset:number,whole:string)=>{const inner=value.trim();if(!inner)return match;const next=whole[offset+match.length]||"";return "**"+inner+"**"+(/[：:;,.!?]$/.test(inner)&&/[\p{L}\p{N}]/u.test(next)?" ":"");});
      if((streaming&&lineIndex!==lines.length-1)||line.includes("`"))return clean;
      // The final streamed token can be an incomplete heading/bold marker. Keep it out of
      // the display until the next chunk arrives; complete source remains unchanged.
      if(/^\s{0,3}#{1,6}\s*$/.test(clean))return "";
      // Strong emphasis can span a soft line break. Let Markdown pair its
      // delimiters before trying to repair a dangling opener at a block end.
      if(continuations?.[lineIndex])return clean;
      const markers=Array.from(clean.matchAll(/(?<![\\*])\*\*(?!\*)/g));
      if(markers.length%2===1){
        const index=markers.at(-1)?.index??-1;
        const suffix=clean.slice(index+2);
        if(index>=0&&(index===0||/[\s([{>]/.test(clean[index-1]))&&(!suffix.trim()||/^[\p{L}\p{N}]/u.test(suffix))){
          if(!suffix.trim())return clean.slice(0,index);
          const trimmed=clean.trimEnd();
          return trimmed+"**"+clean.slice(trimmed.length);
        }
      }
      return clean;
    }).join("");
  }).join("\n");
}

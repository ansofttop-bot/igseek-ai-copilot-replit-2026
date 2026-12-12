/** Remove only known transport/model control markers; keep Markdown and code intact. */
export function cleanAssistantMarkdown(text: string): string {
  let fence: string | null = null;
  let thinking = false;
  return text.replace(/\r\n?/g,"\n").split("\n").map(line=>{
    const mark=line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if(mark&&!thinking){if(!fence)fence=mark[1][0];else if(fence===mark[1][0])fence=null;return line;}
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
      return out.replace(/\[\[PHOTO:[^\]\n]*(?:\]\]|$)/gi,"")
        .replace(/<\|(?:im_start|im_end|endoftext|assistant|system|user|eot_id|end_of_turn|start_header_id|end_header_id)\|>/gi,"")
        .replace(/<\/?(?:final|answer)>/gi,"")
        .replace(/^\s*\[IGSEEK SKILLS ACTIVE:[^\]]*\]\s*$/i,"")
        .replace(/^(#{1,6})(?=[\p{L}\p{N}])/u,"$1 ")
        .replace(/\*\*[ \t]+([^*\n]+?)[ \t]+\*\*/g,(_match,value:string)=>"**"+value.trim()+"**");
    }).join("");
  }).join("\n");
}

// Stable, session-local numeric handles. Never recycle an ID when tabs close.
export class DialogTabs<T extends {isClosed():boolean}> {
  private pages=new Map<number,T>();private next=1;
  constructor(private limit=6){}
  setLimit(limit:number){this.limit=Math.min(6,Math.max(1,Math.trunc(limit)));}
  entries(){for(const [id,p] of this.pages)if(p.isClosed())this.pages.delete(id);return [...this.pages.entries()];}
  attach(p:T){const entries=this.entries();const old=entries.find(([,page])=>p===page);if(old)return old[0];
    if(p.isClosed()||entries.length>=this.limit||this.next>10_000)return;const id=this.next++;this.pages.set(id,p);return id;}
  find(id:number|undefined){return this.entries().find(([n])=>n===id)?.[1];}
  room(){return this.entries().length<this.limit&&this.next<=10_000;}
}

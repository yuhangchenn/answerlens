import React,{useEffect,useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {parseMarkdownToBlocks} from '@plannotator/ui/utils/parser';
import {MermaidBlock} from '@plannotator/ui/components/MermaidBlock';
import {loadMermaidRuntime} from '@plannotator/ui/utils/mermaid';
import type {Block} from '@plannotator/ui/types';
import {api} from './api';

export type DiagramRepairEntry={line:number;fingerprint:string;code:string|null};
type Doc={id:string;documentHash:string;markdown:string;diagrams?:DiagramRepairEntry[]};
const sessionRepairs=new Map<string,string|null>();
function Card({doc,item,block,english}:{doc:Doc;item:DiagramRepairEntry;block:Block;english:boolean}){
  const key=doc.id+':'+item.line+':'+item.fingerprint;
  const [code,setCode]=useState(sessionRepairs.has(key)?sessionRepairs.get(key):item.code),[draft,edit]=useState<string|null>(null),[preview,show]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false);
  React.useEffect(()=>{
    const receive=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail.key===key)setCode(detail.code);};
    window.addEventListener('diagram-repaired',receive);return ()=>window.removeEventListener('diagram-repaired',receive);
  },[key]);
  
  async function check(){
    const raw=draft?.trim()||'';
    const value=(/^```mermaid\s*\n([\s\S]*?)\n```$/i.exec(raw)?.[1]??raw).trim();
    wait(true);fail('');
    try{if(!value)throw Error(english?'Paste Mermaid source':'请粘贴 Mermaid 源码');
      await (await loadMermaidRuntime()).parse(value);show(value);
    }catch(e){fail(String(e));}finally{wait(false);}
  }
  async function save(value:string|null){
    wait(true);fail('');
    try{await api('/documents/'+encodeURIComponent(doc.id)+'/diagram',{documentHash:doc.documentHash,line:item.line,fingerprint:item.fingerprint,code:value});
      sessionRepairs.set(key,value);setCode(value);window.dispatchEvent(new CustomEvent('diagram-repaired',{detail:{key,code:value}}));edit(null);show('');
    }catch(e){fail(String(e));}finally{wait(false);}
  }
  const diagram=draft===null?code:preview;
  const actions = draft === null && code ? <>
    <button type="button" className="diagram-source-action" onClick={()=>{edit(code);show('');fail('');}}>
      {english?'Edit diagram source':'编辑图表源码'}
    </button>
    <button type="button" className="diagram-source-action" disabled={busy} onClick={()=>save(null)}>
      {english?'Restore original':'恢复原始内容'}
    </button>
  </> : undefined;
  return <div className="diagram-repair annotation-exclude" onClick={e=>e.stopPropagation()}>
    {diagram && <MermaidBlock block={{...block,id:'repair-'+block.id,type:'code',language:'mermaid',content:diagram}} readOnly inlineZoomActions={actions}/>}
    {draft===null ? !code && <button onClick={()=>{edit('');show('');fail('');}}>{english?'Paste Mermaid source':'粘贴 Mermaid 源码'}</button> : <>
      <textarea autoFocus value={draft} disabled={busy} aria-label="Mermaid" placeholder="flowchart TD" onChange={e=>{edit(e.target.value);show('');fail('');}}/>
      <button disabled={busy} onClick={check}>{english?'Preview':'预览'}</button>
      <button disabled={busy||!preview} onClick={()=>save(preview)}>{english?'Save':'保存'}</button>
      <button disabled={busy} onClick={()=>{edit(null);show('');fail('');}}>{english?'Cancel':'取消'}</button></>}
    {error && <p role="alert">{error}</p>}
    <details><summary>{english?'Original content':'查看原始内容'}</summary><pre>{block.content}</pre></details>
  </div>;
}
export function DiagramRepairs({doc,root,english}:{doc:Doc;root:React.RefObject<HTMLElement|null>;english:boolean}){
  const blocks=useMemo(()=>doc.diagrams?.length?parseMarkdownToBlocks(doc.markdown):[],[doc.markdown,doc.diagrams?.length]);
  const [slots,setSlots]=useState<{host:HTMLElement;block:Block;item:DiagramRepairEntry}[]>([]);
  useEffect(()=>{
    const mounts=[],cleanups:(()=>void)[]=[];
    for(const item of doc.diagrams??[]){
      const block=blocks.find(b=>b.type==='paragraph' && b.startLine===item.line);
      if(!block)continue;
      const original=root.current?.querySelector<HTMLElement>('[data-block-id="'+block.id+'"]');
      if(!original)continue;
      const host=document.createElement('div');original.after(host);original.classList.add('diagram-replaced');
      mounts.push({host,block,item});cleanups.push(()=>{original.classList.remove('diagram-replaced');host.remove();});
    }
    setSlots(mounts);return ()=>cleanups.forEach(fn=>fn());
  },[doc.id,doc.documentHash,blocks,root]);
  return <>{slots.map(({host,item,block})=>createPortal(<Card doc={doc} block={block} item={item} english={english}/>,host,block.id))}</>;
}

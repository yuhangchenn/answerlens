import {useEffect,useRef,useState} from 'react';
import {eligibleBlocks,modelsFor,indexBlock,signature,selectedChanges,unreadRanges,applyIntervals} from './reading.js';
import {api} from './api';

type BlockProgress = { read: number; total: number };

const NAME='answerlens-unread';
export function useReading(doc:any,container:any,onProgress:(p:any)=>void) {
  const models=useRef<any[]>([]),saved=useRef<any>(null),queue=useRef<any[]>([]),working=useRef(false);
  const docRef=useRef(doc),update=useRef(onProgress),valid=useRef(true),baseline=useRef('');
  const [selected,setSelected]=useState<any>(null),[readPercent,setReadPercent]=useState(0),[status,setStatus]=useState(''),[ready,setReady]=useState(false);
  const [coverage,setCoverage]=useState<{id:string;hash:string;blocks:Map<string,BlockProgress>} | null>(null);
  docRef.current=doc;update.current=onProgress;
  function refreshModels() {
    const article=container.current?.querySelector('article[data-doc-text-root]');
    if(!article || !baseline.current)return;
    const blocks=eligibleBlocks(article);
    if(signature(blocks)!==baseline.current){valid.current=false;setSelected(null);setStatus('正文发生变化，请重新打开文档');return;}
    const hashes=new Map(models.current.map(model=>[model.blockId,model.textHash]));
    models.current=blocks.map(block=>({...indexBlock(block),textHash:hashes.get(block.dataset.blockId)}));
  }
  function paint() {
    const current=docRef.current;if(!current || !(globalThis as any).Highlight || !(globalThis.CSS as any)?.highlights)return;
    refreshModels();
    const highlight=new (globalThis as any).Highlight();highlight.priority=-100;let total=0,read=0;
    const blocks = new Map<string,BlockProgress>();
    for(const model of models.current) {
      const prior=current.progress?.blocks?.[model.blockId];
      let ranges=prior?.textHash===model.textHash && prior.textLength===model.textLength ? prior.readRanges : [];
      if(current.progress?.legacyReadBlocks?.includes(model.blockId))ranges=[[0,model.textLength]];
      for(const op of queue.current)for(const change of op.changes)if(change.blockId===model.blockId && change.textHash===model.textHash)
        ranges=applyIntervals(ranges,change.start,change.end,op.isRead);
      const blockRead = ranges.reduce((sum:number,[a,b]:number[])=>sum+b-a,0);
      blocks.set(model.blockId, {read:blockRead, total:model.textLength});
      total+=model.textLength;read+=blockRead;
      // Formula strokes are CSS borders. Give each formula a single inherited color.
      for (const segment of model.segments) {
        if (!segment.atom) continue;
        const isRead = ranges.some(([start,end]: number[]) => start <= segment.start && end >= segment.end);
        segment.node.toggleAttribute('data-answerlens-math-unread', valid.current && !segment.annotated && !isRead);
      }
      if(valid.current)for(const range of unreadRanges(model,ranges))highlight.add(range);
    }
    setCoverage({id:current.id,hash:current.documentHash,blocks});
    (CSS as any).highlights.set(NAME,highlight);setReadPercent(total?Math.min(100,read/total*100):0);
  }
  async function flush() {
    if(working.current || !docRef.current || !valid.current)return;
    working.current=true;const active=docRef.current;
    try {
      while(queue.current.length && docRef.current?.id===active.id) {
        setStatus('正在保存阅读进度…');const op=queue.current[0];
        const progress=await api(`/documents/${active.id}/progress`,{...op,op:'mark',documentHash:active.documentHash});
        if(docRef.current?.id!==active.id)return;
        queue.current.shift();docRef.current={...docRef.current,progress};update.current(progress);paint();
      }
      setStatus('阅读进度已保存');
    } catch(error:any){setStatus('进度未保存 · '+error.message+'；点击重试');}
    finally{working.current=false;}
  }
  function clearSelection() {
    saved.current = null;
    setSelected(null);
    window.getSelection()?.removeAllRanges();
  }
  function mark(isRead:boolean) {
    const selection=saved.current,current=docRef.current;
    if(!selection || !current || !valid.current || selection.hash!==current.documentHash)return;
    markRanges(selection.changes, isRead);
  }
  function markRanges(changes: any[], isRead: boolean) {
    if (!changes.length || !valid.current) return;
    const article=container.current?.querySelector('article[data-doc-text-root]');
    if(!article || signature(eligibleBlocks(article))!==baseline.current) {
      valid.current=false;setSelected(null);paint();setStatus('正文发生变化，请重新打开文档');return;
    }
    queue.current.push({changes:changes.map(change=>({...change})),isRead});paint();flush();
  }
  function markBlocks(blockIds: string[], isRead: boolean) {
    const included = new Set(blockIds);
    const changes = models.current.filter(block=>included.has(block.blockId) && block.textLength > 0)
      .map(({blockId, textHash, textLength})=>({blockId, textHash, textLength, start:0, end:textLength}));
    markRanges(changes, isRead);
  }
  useEffect(()=>{paint();},[doc?.progress]);
  useEffect(()=>{
    if(!doc)return;
    let disposed=false,timer:any,busy=false,again=false,initialized=false;
    const id=doc.id;valid.current=true;models.current=[];queue.current=[];saved.current=null;baseline.current='';setSelected(null);setReady(false);setStatus('');
    const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(rebuild,80);});
    async function rebuild() {
      if(disposed)return;if(busy){again=true;return;}busy=true;
      try {
        const article=container.current?.querySelector('article[data-doc-text-root]');if(!article)return;
        const blocks=eligibleBlocks(article),next=signature(blocks);if(!blocks.length)return;
        if(initialized && next!==baseline.current){valid.current=false;paint();setSelected(null);setStatus('正文发生变化，请重新打开文档');return;}
        const nextModels=await modelsFor(blocks);if(disposed)return;models.current=nextModels;
        if(!initialized) {
          baseline.current=next;initialized=true;
          const descriptors=nextModels.filter((m:any)=>m.textLength).map(({blockId,textHash,textLength}:any)=>({blockId,textHash,textLength}));
          const progress=await api(`/documents/${id}/progress`,{op:'load',documentHash:doc.documentHash,descriptors});
          if(disposed)return;docRef.current={...docRef.current,progress};update.current(progress);setReady(true);observer.observe(article,{subtree:true,childList:true,characterData:true});
        }
        paint();
      }catch(error:any){if(!disposed)setStatus('进度未载入 · '+error.message);}
      finally{busy=false;if(again&&!disposed){again=false;rebuild();}}
    }
    function capture() {
      if(!valid.current)return;const selection=getSelection(),article=container.current?.querySelector('article[data-doc-text-root]');
      if(!article || !selection?.rangeCount || selection.isCollapsed)return;
      refreshModels();if(!valid.current)return;
      try {const range=selection.getRangeAt(0),changes=selectedChanges(range,models.current,article);
        if (changes.length) {
          const rect = range.getBoundingClientRect();
          const next = {
            changes, text: range.toString(), hash: doc.documentHash,
            anchor: { x: (rect.left + rect.right) / 2 + window.scrollX,
                      top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY },
          };
          saved.current = next;
          setSelected(next);
        }
      }catch{}
    }
    function reset(event:PointerEvent) {
      const target=event.target as Element,article=container.current?.querySelector('article[data-doc-text-root]');
      if(target instanceof Element && article?.contains(target) && target.closest('[data-block-id]') && !target.closest('button,input,textarea')){saved.current=null;setSelected(null);}
    }
    function key(event:KeyboardEvent){if(event.key==='Escape'){saved.current=null;setSelected(null);}}
    function beforeUnload(event:BeforeUnloadEvent){if(queue.current.length||working.current){event.preventDefault();event.returnValue='';}}
    window.addEventListener('selectionchange',capture,true);window.addEventListener('pointerup',capture,true);window.addEventListener('mouseup',capture,true);
    window.addEventListener('pointerdown',reset,true);window.addEventListener('keydown',key,true);window.addEventListener('beforeunload',beforeUnload);
    if(!(globalThis as any).Highlight || !(CSS as any)?.highlights)setStatus('请使用新版浏览器以启用阅读配色');else timer=setTimeout(rebuild,50);
    return()=>{disposed=true;clearTimeout(timer);observer.disconnect();(globalThis.CSS as any)?.highlights?.delete(NAME);
      for (const model of models.current) {
        for (const segment of model.segments) {
          if (segment.atom) segment.node.removeAttribute('data-answerlens-math-unread');
        }
      }
      window.removeEventListener('selectionchange',capture,true);window.removeEventListener('pointerup',capture,true);window.removeEventListener('mouseup',capture,true);
      window.removeEventListener('pointerdown',reset,true);window.removeEventListener('keydown',key,true);window.removeEventListener('beforeunload',beforeUnload);};
  },[doc?.id,doc?.documentHash]);
  const blockProgress = coverage && coverage.id===doc?.id && coverage.hash===doc?.documentHash ? coverage.blocks : undefined;
  return {selected,percent:Math.round(readPercent),readPercent,blockProgress,status,ready,mark,markBlocks,clearSelection,retry:flush};
}

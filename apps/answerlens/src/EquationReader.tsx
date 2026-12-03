import React,{useEffect,useImperativeHandle,useLayoutEffect,useRef,useState} from 'react';
import {ReadingPane,type PreviewSource} from './ReadingPane';

import {api} from './api';

type Candidate={id:string;number:string;index:number;title:string;preview:string};
type Source=PreviewSource & {title:string};
type Target={id:string;number:string;index?:number;top?:number};
export type EquationPreview = {target:Target|null; choices:Candidate[]; positions:Target[]; top?:number};
const reference=/(?:\bEquations?\b|\bEq\.|公式|式)\s*[(（]\s*((?:[a-z]{1,2}\.)?\d+(?:\.\d+)*[a-z]?)\s*[)）]/gi;
function formulas(root:Element){
  const result=new Map<string,HTMLElement[]>();
  for(const el of root.querySelectorAll<HTMLElement>('.katex-display')){
    const tag=el.querySelector('.katex-html .tag, .katex-html .katex-tag')?.textContent?.trim().match(/^\(((?:[a-z]{1,2}\.)?\d+(?:\.\d+)*[a-z]?)\)$/i);
    if(tag) result.set(tag[1],[...(result.get(tag[1])??[]),el]);
  }
  return result;
}
export function EquationReader({main,section,reply,english,initialPreview,capture,onRestoreFailure}:{
  main:Source;section?:Source;reply?:Source;english:boolean;
  initialPreview?:EquationPreview|null;
  capture?: React.Ref<()=>EquationPreview|null>;
  onRestoreFailure?:()=>void;
}){
  const key='answerlens-equation:'+main.id;
  const [target,setTarget]=useState<Target|null>(()=>{
    if (initialPreview !== undefined) return initialPreview?.target ?? null;
    try{return JSON.parse(sessionStorage.getItem(key)||'null')}catch{return null}
  });
  const scroll=useRef<HTMLDivElement>(null);
  const positions=useRef<Target[]>(initialPreview?.positions ?? []);
  const [choices,setChoices]=useState<Candidate[]>(initialPreview?.choices ?? []);
  const [remote,setRemote]=useState<Source|null>(null);
  const [error,setError]=useState(false);
  const source=[section,reply,main,remote].find(s=>s && s.id===target?.id);
  useImperativeHandle(capture,()=>()=>target || choices.length ? {
    target:target && {...target,top:scroll.current?.scrollTop ?? target.top},
    choices,positions:positions.current,top:scroll.current?.scrollTop,
  } : null,[target,choices]);
  useLayoutEffect(()=>{
    if (choices.length && scroll.current && initialPreview?.top !== undefined) {
      scroll.current.scrollTop=initialPreview.top;
    }
  },[choices,initialPreview]);
  useEffect(()=>{
    setError(false);
    if(!target || source)return;
    let active=true;
    api('/documents/'+encodeURIComponent(target.id)).then(value=>{if(active)setRemote(value);})
      .catch(()=>{if(active){
        if (initialPreview?.target === target){setTarget(null);onRestoreFailure?.();}
        else setError(true);
      }});
    return ()=>{active=false;};
  },[target?.id,source?.id]);
  function navigate(next:Target){
    setChoices([]);sessionStorage.setItem(key,JSON.stringify(next));setTarget(next);
  }
  function back(){
    const previous=positions.current.pop();
    if(previous)navigate(previous);
    else {sessionStorage.removeItem(key);setTarget(null);}
  }
  useEffect(()=>{
    const roots=[
      [document.querySelector('.answer-document [data-doc-text-root]'),main],
      [document.querySelector('.section-reader-scroll .linked-reply-body'),section??main],
      [document.querySelector('section[aria-labelledby="reply-reader-title"] .linked-reply-body'),reply],
      [scroll.current?.querySelector('.linked-reply-body'),source],
    ] as const;
    const cleanup:(()=>void)[]=[];
    const requests=new Map<string,Promise<any>>();
    for(const [root,doc] of roots){
      if(!root || !doc) continue;
      let external:Candidate[]=[];
      let active=true;
      function decorate(){
        const index=formulas(root!);
        const walk=document.createTreeWalker(root!,NodeFilter.SHOW_TEXT);
        const nodes:Text[]=[];
        while(walk.nextNode())nodes.push(walk.currentNode as Text);
        for(const node of nodes){
          if(node.parentElement?.closest('a,code,pre,button,.katex,textarea,script,style'))continue;
          for(const match of [...node.data.matchAll(reference)].reverse()){
            if(!index.has(match[1]) && !external.some(c=>c.number===match[1]))continue;
            const part=node.splitText(match.index!);
            part.splitText(match[0].length);
            const a=document.createElement('a');
            a.href='#equation-'+match[1];a.dataset.equation=match[1];a.className='equation-reference';
            part.replaceWith(a);a.append(part);
          }
        }
      }
      const observer=new MutationObserver(()=>{observer.disconnect();decorate();observe();});
      function observe(){observer.observe(root!,{childList:true,subtree:true});}
      decorate();observe();
      if(!requests.has(doc.id))requests.set(doc.id,api('/documents/'+encodeURIComponent(doc.id)+'/equations'));
      requests.get(doc.id)!.then(rows=>{if(active && Array.isArray(rows)){external=rows;observer.disconnect();decorate();observe();}}).catch(()=>{});

      const click=(event:Event)=>{
        const a=(event.target as Element).closest('a[data-equation]') as HTMLElement|null;
        if(!a || window.getSelection()?.toString())return;
        event.preventDefault();event.stopPropagation();
        const number=a.dataset.equation!;
        const local=formulas(root).get(number);
        const candidates=local?.map((el,index)=>({id:doc.id,title:doc.title,number,index,preview:el.querySelector('annotation')?.textContent || el.textContent || ''}))
          ?? external.filter(c=>c.number===number);
        if(!candidates.length)return;
        if(target && scroll.current?.contains(a))positions.current.push({...target,top:scroll.current.scrollTop});
        else positions.current=[];
        if(candidates.length>1)setChoices(candidates);
        else navigate({id:candidates[0].id,number,index:candidates[0].index});
      };
      root.addEventListener('click',click);
      cleanup.push(()=>{active=false;observer.disconnect();root.removeEventListener('click',click);});
    }
    return ()=>cleanup.forEach(fn=>fn());
  },[main.id,main.markdown,section?.id,section?.markdown,reply?.id,reply?.markdown,source?.id,target?.number,target?.index,choices.length]);
  useLayoutEffect(()=>{
    const box=scroll.current;
    if(!box || !target)return;
    if(choices.length || !source)return;
    function position(){
      const formula=formulas(box!).get(target!.number)?.[target!.index??0];
      if(!formula)return false;
      if(target!.top!==undefined){box!.scrollTop=target!.top;return true;}

      box!.scrollTop+=formula.getBoundingClientRect().top-box!.getBoundingClientRect().top-box!.clientHeight/3;
      formula.animate?.([{background:'var(--al-selected)'},{background:'transparent'}],{duration:1500});
      return true;
    }
    if(position())return;
    const observer=new MutationObserver(()=>{if(position())observer.disconnect();});
    observer.observe(box,{childList:true,subtree:true});
    return ()=>observer.disconnect();
  },[target,source?.id,choices.length]);
  function close(){
    positions.current=[];setChoices([]);sessionStorage.removeItem(key);setTarget(null);
  }
  const common={titleId:'equation-reader-title',english,equation:true,close};
  if(choices.length)return <ReadingPane {...common} title={english?'Choose equation source':'选择公式来源'} scrollRef={scroll}
    back={target?()=>{setChoices([]);positions.current.pop();}:undefined}>
    {choices.map(c=><button key={c.id+':'+c.index} onClick={()=>navigate({id:c.id,number:c.number,index:c.index})}>{c.title} · {c.preview}</button>)}
  </ReadingPane>;
  if(target && !source)return <ReadingPane {...common} title={english?'Equation':'公式'} back={positions.current.length?back:undefined}>
    {error?(english?'Document unavailable':'文档不可用'):'…'}
  </ReadingPane>;
  if(!source || !target)return null;
  return <ReadingPane {...common} title={source.title} source={source} scrollRef={scroll}
    back={positions.current.length?back:undefined}
    onScroll={e=>sessionStorage.setItem(key,JSON.stringify({...target,top:e.currentTarget.scrollTop}))}/>;
}

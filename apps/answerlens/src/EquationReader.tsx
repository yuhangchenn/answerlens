import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';

type Source={id:string;title:string;markdown:string};
type Target={id:string;number:string;top?:number};
const reference=/(?:\bEquations?\b|\bEq\.|公式|式)\s*[(（]\s*(\d+(?:\.\d+)*[a-z]?)\s*[)）]/gi;
function formulas(root:Element){
  const result=new Map<string,HTMLElement|null>();
  for(const el of root.querySelectorAll<HTMLElement>('.katex-display')){
    const tag=el.querySelector('.katex-html .tag, .katex-html .katex-tag')?.textContent?.trim().match(/^\((\d+(?:\.\d+)*[a-z]?)\)$/i);
    if(tag) result.set(tag[1],result.has(tag[1])?null:el);
  }
  return result;
}
export function EquationReader({main,section,reply,english}:{main:Source;section?:Source;reply?:Source;english:boolean}){
  const key='answerlens-equation:'+main.id;
  const [target,setTarget]=useState<Target|null>(()=>{try{return JSON.parse(sessionStorage.getItem(key)||'null')}catch{return null}});
  const scroll=useRef<HTMLDivElement>(null);
  const positions=useRef<number[]>([]);
  const source=[section,reply,main].find(s=>s && s.id===target?.id);
  useEffect(()=>{
    const roots=[
      [document.querySelector('.answer-document [data-doc-text-root]'),main],
      [document.querySelector('.section-reader-scroll .linked-reply-body'),section??main],
      [document.querySelector('section[aria-labelledby="reply-reader-title"] .linked-reply-body'),reply],
      [scroll.current?.querySelector('.linked-reply-body'),source],
    ] as const;
    const cleanup:(()=>void)[]=[];
    for(const [root,doc] of roots){
      if(!root || !doc) continue;
      function decorate(){
        const index=formulas(root!);
        const walk=document.createTreeWalker(root!,NodeFilter.SHOW_TEXT);
        const nodes:Text[]=[];
        while(walk.nextNode())nodes.push(walk.currentNode as Text);
        for(const node of nodes){
          if(node.parentElement?.closest('a,code,pre,button,.katex,textarea,script,style'))continue;
          for(const match of [...node.data.matchAll(reference)].reverse()){
            if(!index.get(match[1]))continue;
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
      const click=(event:Event)=>{
        const a=(event.target as Element).closest('a[data-equation]') as HTMLElement|null;
        if(!a || window.getSelection()?.toString())return;
        event.preventDefault();event.stopPropagation();
        if(scroll.current && scroll.current.contains(a))positions.current.push(scroll.current.scrollTop);
        else positions.current=[];
        const next={id:doc.id,number:a.dataset.equation!};
        sessionStorage.setItem(key,JSON.stringify(next));setTarget(next);
      };
      root.addEventListener('click',click);
      cleanup.push(()=>{observer.disconnect();root.removeEventListener('click',click);});
    }
    return ()=>cleanup.forEach(fn=>fn());
  },[main.id,main.markdown,section?.id,section?.markdown,reply?.id,reply?.markdown,source?.id,target?.number]);
  useLayoutEffect(()=>{
    const box=scroll.current;
    if(!box || !target)return;
    const formula=formulas(box).get(target.number);
    if(target.top!==undefined)box.scrollTop=target.top;
    else if(formula){
      box.scrollTop+=formula.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/3;
      formula.animate?.([{background:'var(--al-selected)'},{background:'transparent'}],{duration:1500});
    }
  },[target,source?.id]);
  if(!source || !target)return null;
  return <section className="reply-reader equation-reader"><header className="reply-reader-header"><h2>{source.title}</h2>
    <button onClick={()=>{
      const top=positions.current.pop();
      if(top!==undefined && scroll.current){scroll.current.scrollTop=top;return;}
      sessionStorage.removeItem(key);setTarget(null);
    }}>{english?'Back':'返回'}</button></header>
    <div ref={scroll} className="reply-reader-scroll" onScroll={e=>sessionStorage.setItem(key,JSON.stringify({...target,top:e.currentTarget.scrollTop}))}>
      <RenderedMarkdown className="linked-reply-body" markdown={source.markdown} resolveImage={src=>({kind:'src',src:/^(https?:|data:|blob:)/i.test(src)?src:'/api/reader/documents/'+encodeURIComponent(source.id)+'/asset?path='+encodeURIComponent(src)})}/>
    </div></section>;
}

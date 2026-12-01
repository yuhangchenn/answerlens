import React,{useEffect,useRef,useState} from 'react';
import {api} from './api';

type Graph={nodes:{id:string;title:string}[];edges:{from:string;to:string;kind:'reply'|'sequence'}[]};

export function RelationshipGraph({id,english,revision,library}:{id:string;english:boolean;revision:unknown;library:unknown}) {
  const [open,setOpen]=useState(()=>localStorage.getItem('answerlens-graph')!=='closed');
  const [graph,setGraph]=useState<Graph|null>(null);
  const [failed,setFailed]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (!open) return;
    let active=true;
    setFailed(false);
    api('/documents/'+encodeURIComponent(id)+'/graph').then(data=>{
      if (!Array.isArray(data?.nodes) || !Array.isArray(data?.edges)) throw new Error("Invalid graph");
      if(active) setGraph(old=>JSON.stringify(old)===JSON.stringify(data)?old:data);
    }).catch(()=>{if(active) setFailed(true);});
    return ()=>{active=false;};
  },[id,open,revision,library]);
  useEffect(()=>{
    const box=list.current;
    const item=box?.querySelector<HTMLElement>('[aria-current]');
    if(box && item) box.scrollTop+=item.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/2;
  },[graph,id,open]);
  const rows:React.ReactNode[]=[];
  if(graph){
    const seen=new Set<string>();
    const titles=new Map(graph.nodes.map(node=>[node.id,node.title]));
    const incoming=new Set(graph.edges.map(edge=>edge.to));
    const children=new Map<string,Graph['edges']>();
    for(const edge of graph.edges){
      if(!children.has(edge.from)) children.set(edge.from,[]);
      children.get(edge.from)!.push(edge);
    }
    function visit(node:string,depth:number,kind?:'sequence'|'reply'){
      if(seen.has(node)) return;
      seen.add(node);
      const relation=kind==='sequence'?(english?'Next chapter':'下一篇'):kind==='reply'?(english?'Follow-up':'追问'):'';
      rows.push(<a key={node} href={'/reader/'+encodeURIComponent(node)} aria-current={node===id?'page':undefined}
        onClick={event=>{if(node===id) event.preventDefault();}} style={{paddingInlineStart:8+Math.min(depth,6)*10}}
        title={[relation,titles.get(node)].filter(Boolean).join(' · ')}>
        {kind && <span aria-label={relation}>{kind==='reply'?'└ ':'↓ '}</span>}{titles.get(node)}</a>);
      const links=children.get(node)??[];
      for(const edge of links) if(edge.kind==='reply') visit(edge.to,depth+1,'reply');
      for(const edge of links) if(edge.kind==='sequence') visit(edge.to,depth,'sequence');
    }
    for(const node of graph.nodes) if(!incoming.has(node.id)) visit(node.id,0);
    for(const node of graph.nodes) visit(node.id,0);
  }
  return <section className="relation-graph"><button aria-expanded={open} onClick={()=>{
    localStorage.setItem('answerlens-graph',open?'closed':'open');setOpen(!open);
  }}>{open?'▾':'▸'} {english?'Relationship graph':'关系图谱'}</button>
    {open && <div ref={list}>{graph?rows:failed?(english?'Could not load graph':'图谱加载失败'):'…'}</div>}</section>;
}

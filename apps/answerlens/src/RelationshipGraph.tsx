import {readingPreference} from './preferences';
import {PanelActionIcon} from './PanelActionIcon';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';
import {parseTableContent} from '@plannotator/ui/components/blocks/TableBlock';
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {api} from './api';

type Graph={nodes:{id:string;title:string}[];edges:{from:string;to:string;kind:'reply'|'sequence'}[]};

export function RelationshipGraph({id,english,revision,library,notation,fill,searchShortcut,searchRequested,onSearchFocused,onPreviewDrag,onPreviewDragEnd,renderChapterDrop,footer}:{fill:boolean;footer?:React.ReactNode;notation?:string;id:string;english:boolean;revision:unknown;library:unknown;searchShortcut?:string;searchRequested?:boolean;onSearchFocused?:()=>void;onPreviewDrag?:(event:React.DragEvent<HTMLAnchorElement>,id:string)=>void;onPreviewDragEnd?:()=>void;renderChapterDrop?:(id:string,direction:'previous'|'next',available:boolean,title:string)=>React.ReactNode}) {
  const key='answerlens-reference:'+id;
  const [fromGraph]=useState(()=>new URLSearchParams(location.search).get('reference')==='graph');
  const [view,setView]=useState(()=>fromGraph ? 'graph' : localStorage.getItem(key) || 'notation');
  const [query,setQuery]=useState('');
  const filteredNotation = useMemo(() => {
    const search = query.trim().replace(/^(\${1,2})(.+)\1$/, '$2').trim().replace(/\\\|/g, '|');
    if (!notation || !search) return notation;
    const [header,divider,...lines] = notation.trim().split(/\r?\n/);
    const {rows} = parseTableContent(notation);
    const meaningSearch = search.toLowerCase();
    const matches = lines.filter((_, index) =>
      rows[index]?.[0]?.includes(search) || rows[index]?.[1]?.toLowerCase().includes(meaningSearch)
    );
    return matches.length ? [header,divider,...matches].join('\n') : undefined;
  }, [notation,query]);
  const showTable=!!notation && view==='notation';
  const graphLabel=english?'Relationship graph':'关系图谱', tableLabel=english?'Notation table':'符号表';
  const [open,setOpen]=useState(()=>fromGraph || localStorage.getItem(key+':open')!=='closed');
  const [graph,setGraph]=useState<Graph|null>(null);
  const [failed,setFailed]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{
    if (!fromGraph) return;
    const url=new URL(location.href);
    if (url.searchParams.get('reference')!=='graph') return;
    localStorage.setItem(key,'graph');
    localStorage.setItem(key+':open','open');
    url.searchParams.delete('reference');
    history.replaceState(history.state,'',url);
  },[fromGraph,key]);
  useLayoutEffect(()=>{
    if (!searchRequested || !notation) return;
    if (!showTable || !open) {
      setView('notation');
      setOpen(true);
      localStorage.setItem(key,'notation');
      localStorage.setItem(key+':open','open');
      return;
    }
    searchInput.current?.focus({preventScroll:true});
    searchInput.current?.select();
    onSearchFocused?.();
  },[key,notation,searchRequested,showTable,open,onSearchFocused]);
  useEffect(()=>{
    if (!open || showTable) return;
    let active=true;
    setFailed(false);
    api('/documents/'+encodeURIComponent(id)+'/graph').then(data=>{
      if (!Array.isArray(data?.nodes) || !Array.isArray(data?.edges)) throw new Error("Invalid graph");
      if(active) setGraph(old=>JSON.stringify(old)===JSON.stringify(data)?old:data);
    }).catch(()=>{if(active) setFailed(true);});
    return ()=>{active=false;};
  },[id,open,revision,library,showTable]);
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
    const replyNodes=new Set(graph.edges.filter(edge=>edge.kind==='reply').map(edge=>edge.to));
    const sequences=graph.edges.filter(edge=>edge.kind==='sequence');
    const hasPrevious=new Set(sequences.map(edge=>edge.to));
    const hasNext=new Set(sequences.map(edge=>edge.from));
    const children=new Map<string,Graph['edges']>();
    for(const edge of graph.edges){
      if(!children.has(edge.from)) children.set(edge.from,[]);
      children.get(edge.from)!.push(edge);
    }
    function visit(node:string,depth:number,kind?:'sequence'|'reply'){
      if(seen.has(node)) return;
      seen.add(node);
      const relation=kind==='sequence'?(english?'Next chapter':'下一篇'):kind==='reply'?(english?'Follow-up':'追问'):'';
      const canLink = !replyNodes.has(node);
      rows.push(<React.Fragment key={node}>
        {canLink && renderChapterDrop?.(node,'previous',!hasPrevious.has(node),titles.get(node) ?? node)}
        <a href={'/reader/'+encodeURIComponent(node)+(node===id?'':'?reference=graph')} aria-current={node===id?'page':undefined}
        draggable={!!onPreviewDrag} onDragStart={event=>onPreviewDrag?.(event,node)} onDragEnd={onPreviewDragEnd}
        onClick={event=>{if(node===id) event.preventDefault();}} style={{paddingInlineStart:8+Math.min(depth,6)*10}}
        title={[relation,titles.get(node)].filter(Boolean).join(' · ')}>
        {kind && <span aria-label={relation}>{kind==='reply'?'└ ':'↓ '}</span>}{titles.get(node)}</a>
        {canLink && renderChapterDrop?.(node,'next',!hasNext.has(node),titles.get(node) ?? node)}
      </React.Fragment>);
      const links=children.get(node)??[];
      for(const edge of links) if(edge.kind==='reply') visit(edge.to,depth+1,'reply');
      for(const edge of links) if(edge.kind==='sequence') visit(edge.to,depth,'sequence');
    }
    for(const node of graph.nodes) if(!incoming.has(node.id)) visit(node.id,0);
    for(const node of graph.nodes) visit(node.id,0);
  }
  const [height,setHeight]=useState(()=>{
    const value=Number(readingPreference('answerlens-reference-height') ?? 36);
    return Number.isFinite(value)?Math.max(18,Math.min(80,value)):36;
  });
  const drag=useRef<{start:number;height:number;available:number}|null>(null);
  function resize(value:number){
    const percent=Math.max(18,Math.min(80,Math.round(value)));
    setHeight(percent);
    localStorage.setItem('answerlens-reference-height',String(percent));
  }
  const title=showTable?tableLabel:graphLabel;
  const alternate=showTable?graphLabel:tableLabel;
  const switchLabel=english?'Switch to '+alternate:'切换到'+alternate;
  const foldLabel=english?(open?'Collapse ':'Expand ')+title:(open?'收起':'展开')+title;
  return <section className="relation-graph" style={open?{height:fill?'100%':height+'%'}:undefined}>
    {open && !fill && <span className="reference-divider" role="separator" aria-orientation="horizontal"
      tabIndex={0} aria-label={english?'Resize reference pane':'调整参考栏高度'} aria-valuemin={18} aria-valuemax={80}
      aria-valuenow={height} aria-valuetext={height+'%'}
      onPointerDown={event=>{
        if(event.button!==0)return;
        const pane=event.currentTarget.parentElement!, parent=pane.parentElement!;
        const css=getComputedStyle(parent);
        const available=parent.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
        if(available<=0)return;
        event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);
        drag.current={start:event.clientY,height:pane.getBoundingClientRect().height*100/available,available};
      }}
      onPointerMove={event=>{
        const start=drag.current;
        if(start && event.currentTarget.hasPointerCapture(event.pointerId))
          resize(start.height+(start.start-event.clientY)*100/start.available);
      }}
      onLostPointerCapture={()=>{drag.current=null;}}
      onKeyDown={event=>{
        if(event.key!=='ArrowUp' && event.key!=='ArrowDown')return;
        event.preventDefault();resize(height+(event.key==='ArrowUp'?2:-2));
      }}/>}
    <header>
    <h2 className="outline-title">{notation ? <button type="button" className="left-view-switch"
      title={switchLabel} aria-label={switchLabel} onClick={()=>{
        const next=showTable?'graph':'notation';
        setView(next);localStorage.setItem(key,next);
        if (!open){setOpen(true);localStorage.setItem(key+':open','open');}
      }}>{title}<PanelActionIcon action="switch"/></button> : title}</h2>
    <button type="button" className="panel-action-button reference-fold" aria-label={foldLabel} title={foldLabel}
      aria-expanded={open} onClick={()=>{
        localStorage.setItem(key+':open',open?'closed':'open');setOpen(!open);
      }}><PanelActionIcon action={open?'collapse':'expand'}/></button></header>
    {open && showTable && <div className="notation-search-box"><input ref={searchInput} className="notation-search" type="search"
      aria-label={english?'Search symbols or meanings':'搜索符号或释义'} placeholder={english?'Search symbols or meanings':'搜索符号或释义'}
      value={query} onChange={event=>setQuery(event.currentTarget.value)}
      onKeyDown={event=>{
        if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          setQuery('');
        }
      }}/>{searchShortcut && <kbd className="notation-search-key">{searchShortcut}</kbd>}</div>}
    {open && <div ref={list}>{showTable ? filteredNotation
      ? <RenderedMarkdown markdown={filteredNotation} className="notation-table"/>
      : <p className="notation-empty" role="status">{english?'No matching entries':'没有匹配的条目'}</p>
      : <>{graph?rows:failed?(english?'Could not load graph':'图谱加载失败'):'…'}
        {footer && <footer className="relation-graph-footer">{footer}</footer>}</>}</div>}</section>;
}

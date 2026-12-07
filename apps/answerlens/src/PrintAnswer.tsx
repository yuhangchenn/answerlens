import React from 'react';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';
import {MermaidBlock} from '@plannotator/ui/components/MermaidBlock';
import {isMermaidLanguage} from '@plannotator/ui/components/diagramLanguages';
import type {DiagramRepairEntry} from './DiagramRepairs';

export function PrintAnswer({id,title,markdown,diagrams=[]}:{
  id:string; title:string; markdown:string; diagrams?:DiagramRepairEntry[];
}) {
  const repairs=new Map(diagrams.map(({line,code})=>[line,code]));
  return <main className="pdf-answer">
    <h1>{title}</h1>
    <RenderedMarkdown markdown={markdown} className="linked-reply-body"
      renderCodeBlock={(block,fallback)=>isMermaidLanguage(block.language)
        ? <MermaidBlock block={block} readOnly/> : fallback}
      renderParagraph={(block,fallback)=>{
        if (!repairs.has(block.startLine)) return fallback;
        const code=repairs.get(block.startLine);
        return code ? <MermaidBlock block={{...block,type:'code',language:'mermaid',content:code}} readOnly/> : null;
      }}
      resolveImage={src=>{
        if (/^data:image\//i.test(src)) return {kind:'src',src};
        return {kind:'src',src:'/api/reader/documents/'+encodeURIComponent(id)+'/asset?path='+encodeURIComponent(src)};
      }}/>
  </main>;
}

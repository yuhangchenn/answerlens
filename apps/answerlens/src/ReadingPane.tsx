import React,{useRef} from 'react';
import {DiagramRepairs,type DiagramRepairEntry} from './DiagramRepairs';
import {PanelActionIcon} from './PanelActionIcon';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';
import {MermaidBlock} from '@plannotator/ui/components/MermaidBlock';
import {isMermaidLanguage} from '@plannotator/ui/components/diagramLanguages';

export function PreviewMarkdown(props: Pick<React.ComponentProps<typeof RenderedMarkdown>, 'markdown' | 'resolveImage'>) {
  return <RenderedMarkdown {...props} className="linked-reply-body"
    renderCodeBlock={(block,fallback)=>isMermaidLanguage(block.language)
      ? <MermaidBlock block={block} readOnly/>
      : fallback}/>;
}


export type PreviewSource={id:string;markdown:string;documentHash?:string;diagrams?:DiagramRepairEntry[]};

type Props={
  title:string; titleId:string; english:boolean; close:()=>void; back?:()=>void;
  source?:PreviewSource; scrollRef?:React.RefObject<HTMLDivElement|null>;
  onScroll?:React.UIEventHandler<HTMLDivElement>; hidden?:boolean; equation?:boolean; children?:React.ReactNode;
};
export function ReadingPane({title,titleId,english,close,back,source,scrollRef,onScroll,hidden,equation,children}:Props){
  const localScroll=useRef<HTMLDivElement>(null);
  const paneScroll=scrollRef ?? localScroll;
  const closeLabel=english?'Close reading pane':'关闭阅读窗';
  return <section className={'reply-reader'+(equation?' equation-reader':'')} hidden={hidden} aria-labelledby={titleId}>
    <header className="reply-reader-header"><h2 id={titleId}>{title}</h2>
      <div className="reply-reader-header-actions">
        {back && <button type="button" onClick={back} title={english?'Back':'返回'} aria-label={english?'Back':'返回'}>←</button>}
        <button type="button" className="panel-action-button" title={closeLabel} aria-label={closeLabel} onClick={close}><PanelActionIcon action="close"/></button>
      </div>
    </header>
    <div ref={paneScroll} onScroll={onScroll} className={'reply-reader-scroll'+(equation?'':' section-reader-scroll')} tabIndex={0} aria-labelledby={titleId}>
      {source && <PreviewMarkdown markdown={source.markdown}
        resolveImage={src=>({kind:'src',src:/^(https?:|data:|blob:)/i.test(src)?src:'/api/reader/documents/'+encodeURIComponent(source.id)+'/asset?path='+encodeURIComponent(src)})}/>}
      {source?.documentHash && !!source.diagrams?.length &&
        <DiagramRepairs doc={{...source,documentHash:source.documentHash}} root={paneScroll} english={english}/>}
      {children}
    </div>
  </section>;
}

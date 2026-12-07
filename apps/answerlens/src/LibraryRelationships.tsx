import {useEffect,useState} from 'react';
import {api} from './api';
import type {LibraryDocument} from './LibraryList';
import type {Translate} from './i18n';

type Row={id:string;title:string;depth:number};
type Group={rows:Row[];related:boolean};

export function LibraryRelationships({t,documents}:{t:Translate;documents:LibraryDocument[]}) {
  const [groups,setGroups]=useState<Group[]>();
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setFailed(false);
    api('/library/relationships',undefined,controller.signal).then(data=>{
      if (!controller.signal.aborted) setGroups(data.groups);
    }).catch(()=>{
      if (!controller.signal.aborted) setFailed(true);
    });
    return ()=>controller.abort();
  },[attempt]);
  const rank=new Map(documents.map((doc,index)=>[doc.id,index]));
  const sorted=groups?.slice().sort((a,b)=>(rank.get(a.rows[0].id) ?? Infinity)-(rank.get(b.rows[0].id) ?? Infinity));
  const standalone=sorted?.filter(group=>!group.related).flatMap(group=>group.rows) ?? [];
  const renderRows=(rows:Row[])=><ul>{rows.map(row=><li key={row.id} style={{paddingInlineStart:Math.min(row.depth,8)*16}}>
    {row.depth>0 && <span aria-hidden="true">↳ </span>}
    <a href={'/reader/'+encodeURIComponent(row.id)+'?reference=graph'}>{row.title}</a>
  </li>)}</ul>;
  if (failed) return <p role="alert">{t('关系分类加载失败')} <button type="button" onClick={()=>retry(value=>value+1)}>{t('重试')}</button></p>;
  if (!sorted) return <p role="status">{t('正在加载关系分类…')}</p>;
  if (!sorted.length) return <p>{t('暂无文档')}</p>;
  return <div className="library-relationships">
    {sorted.filter(group=>group.related).map(group=><details key={group.rows[0].id} open>
      <summary>{group.rows[0].title} <small>{group.rows.length} {t('文档')}</small></summary>
      {renderRows(group.rows)}
    </details>)}
    {standalone.length>0 && <section><h2>{t('独立文档')}</h2>{renderRows(standalone)}</section>}
  </div>;
}

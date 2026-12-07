import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {api} from './api';
import type {Translate} from './i18n';

export type LibraryDocument = {id: string; title: string; createdAt?:string; lastOpenedAt?:string; archived?: boolean; folderId?: string | null; previousId?:string; nextId?:string; replyCount?:number; questionCount?:number; readPercent?: number};
export type LibraryFolder = {id: string; name: string; parentId?:string|null; order?:number};
export type LibraryData = {documents: LibraryDocument[]; folders: LibraryFolder[]};

export function LibraryList({t, documents, folders, currentId, currentReadPercent, onChange, desktop, onPreviewDrag, onPreviewDragEnd, sequenceDocuments = documents}: LibraryData & {
  sequenceDocuments?: LibraryDocument[];
  onPreviewDrag?: (event: React.DragEvent<HTMLAnchorElement>, id: string) => void;
  onPreviewDragEnd?: () => void;
  desktop?: {selected:string[]; select:(id:string,range:boolean)=>void; archived:boolean};
  t: Translate; currentId: string; currentReadPercent?: number; onChange: (data: LibraryData) => void;
}) {
  const [archived,setArchived] = useState(false);
  const [menu,setMenu] = useState('');
  const [renameTitle,setRenameTitle] = useState<string | null>(null);
  const [menuPosition,setMenuPosition] = useState({top:0,right:0,above:false});
  const menuPanel = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const menuOpen = !!menu && renameTitle === null;
  useEffect(()=>{
    if (!menuOpen) return;
    menuPanel.current?.querySelector('button')?.focus({preventScroll:true});
    function closeOutside(event: PointerEvent) {
      const target = event.target as Node;
      if (!menuPanel.current?.contains(target) && !menuTrigger.current?.contains(target)) setMenu('');
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setMenu('');
      menuTrigger.current?.focus();
    }
    function closeOnLayoutChange() { setMenu(''); }
    document.addEventListener('pointerdown',closeOutside);
    document.addEventListener('keydown',closeOnEscape);
    window.addEventListener('scroll',closeOnLayoutChange,true);
    window.addEventListener('resize',closeOnLayoutChange);
    return ()=>{
      document.removeEventListener('pointerdown',closeOutside);
      document.removeEventListener('keydown',closeOnEscape);
      window.removeEventListener('scroll',closeOnLayoutChange,true);
      window.removeEventListener('resize',closeOnLayoutChange);
    };
  },[menu,menuOpen]);
  const [sequenceDirection,setSequenceDirection] = useState<'previous' | 'next' | null>(null);
  const [sequenceQuery,setSequenceQuery] = useState('');
  const [moving,setMoving] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const visible = desktop ? documents : documents.filter(item => !!item.archived === archived);

  async function update(path: string, data: unknown, done?: () => void) {
    setBusy(true); setError('');
    try {
      onChange(await api(path,data));
      setMenu(''); setMoving(false);setRenameTitle(null);setSequenceDirection(null);
      done?.();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function manage(id: string, action: unknown, done?: () => void) {
    return update('/documents/' + encodeURIComponent(id) + '/library',action,done);
  }

  return <>
    {!desktop && <div className="library-controls">
      <a href="/">{t('打开阅读库')}</a>
      <div className="library-views">
        <button type="button" aria-pressed={!archived} onClick={()=>{setArchived(false);setMenu('');}}>{t('阅读中')}</button>
        <button type="button" aria-pressed={archived} onClick={()=>{setArchived(true);setMenu('');}}>{t('已归档')}</button>
      </div>
    </div>}
    {error && <p role="alert">{t(error)}</p>}
    {visible.map(item=>{
      const title = item.title;
      const percent = (item.id===currentId ? currentReadPercent : undefined) ?? item.readPercent ?? 0;
      const displayPercent = percent === 100 ? 100 : Math.min(99,Math.round(percent));
      const itemClass = (desktop?.selected.includes(item.id) || item.id===currentId) ? 'left-panel-item active' : 'left-panel-item';
      const itemStyle = {color:`color-mix(in srgb, var(--al-read) ${percent}%, var(--al-unread))`};
      const counts = <small className="library-item-counts">{t("我的疑问")} {item.questionCount ?? 0} · {t("关联回复")} {item.replyCount ?? 0}</small>;
      return <div className="library-entry" key={item.id}>
        <div className="library-row">
          {menu===item.id && renameTitle !== null ? <form className={itemClass + " library-rename"} style={itemStyle} onSubmit={event=>{
            event.preventDefault();
            if (!busy && renameTitle.trim()) void manage(item.id,{op:'rename',title:renameTitle});
          }}>
            <input autoFocus aria-label={t('文档标题')} value={renameTitle} maxLength={200} readOnly={busy}
              onFocus={event=>event.currentTarget.select()} onChange={event=>setRenameTitle(event.currentTarget.value)}
              onBlur={()=>{if(!busy){setMenu('');setRenameTitle(null);}}}
              onKeyDown={event=>{if(event.key==='Escape' && !busy){event.preventDefault();setMenu('');setRenameTitle(null);menuTrigger.current?.focus();}}}/>
            {counts}
          </form> : <a className={itemClass}
            draggable={!!desktop || !!onPreviewDrag} onDragEnd={onPreviewDragEnd} onDragStart={event=>{
              if (!desktop) {
                onPreviewDrag?.(event,item.id);
                return;
              }
              const ids = desktop?.selected.includes(item.id) ? desktop.selected : [item.id];
              event.dataTransfer.setData('application/x-answerlens-documents',JSON.stringify(ids));
              event.dataTransfer.effectAllowed='move';
            }}
            onClick={event=>{if(desktop && (event.metaKey || event.ctrlKey || event.shiftKey)) {
              event.preventDefault();desktop.select(item.id,event.shiftKey);
            }}}
            href={'/reader/'+encodeURIComponent(item.id)} title={`${t('已读')} ${displayPercent}%`}
            style={itemStyle} aria-current={item.id===currentId?'page':undefined}>{title}{counts}</a>}
          <button type="button" aria-label={t('文档操作') + ': ' + title} aria-expanded={menu===item.id && renameTitle === null} disabled={busy}
            onClick={event=>{
              const trigger = event.currentTarget;
              const rect = trigger.getBoundingClientRect();
              const above = window.innerHeight-rect.bottom < 190 && rect.top > 190;
              menuTrigger.current = trigger;
              setMenuPosition({top:above ? rect.top-6 : rect.bottom+6,right:Math.max(8,window.innerWidth-rect.right),above});
              setMenu(menu===item.id?'':item.id);setMoving(false);setRenameTitle(null);setSequenceDirection(null);setError('');
            }}>⋯</button>
        </div>
        {menu===item.id && renameTitle === null && createPortal(<div className="library-actions library-popover" ref={menuPanel}
          style={{top:menuPosition.top,right:menuPosition.right,transform:menuPosition.above ? 'translateY(-100%)' : undefined}}>
          <button type="button" disabled={busy} onClick={()=>{setMoving(false);setRenameTitle(title);}}>{t('重命名')}</button>
          {(['previous','next'] as const).map(direction=><button key={direction} type="button" disabled={busy}
            onClick={()=>{setSequenceDirection(direction);setSequenceQuery('');setMoving(false);setError('');}}>
            {t(direction === 'previous' ? '设置上一篇' : '设置下一篇')}
          </button>)}
          {sequenceDirection && (() => {
            const linkedId = sequenceDirection === 'previous' ? item.previousId : item.nextId;
            const linked = sequenceDocuments.find(doc=>doc.id===linkedId);
            const candidates = sequenceDocuments.filter(doc=>doc.id!==item.id &&
              !(sequenceDirection === 'previous' ? doc.nextId : doc.previousId) &&
              doc.title.toLocaleLowerCase().includes(sequenceQuery.trim().toLocaleLowerCase()));
            return <div className="sequence-picker">
              {linkedId ? <>
                <span>{linked?.title ?? linkedId}</span>
                <button type="button" disabled={busy} onClick={()=>void manage(item.id,{op:'sequence',direction:sequenceDirection,targetId:null})}>{t('解除关联')}</button>
              </> : <>
                <input autoFocus type="search" aria-label={t('搜索文档')} placeholder={t('搜索文档')} value={sequenceQuery}
                  onChange={event=>setSequenceQuery(event.currentTarget.value)}/>
                <div className="sequence-candidates">
                  {candidates.map(candidate=><button type="button" key={candidate.id} disabled={busy}
                    onClick={()=>void manage(item.id,{op:'sequence',direction:sequenceDirection,targetId:candidate.id})}>{candidate.title}</button>)}
                  {!candidates.length && <small>{t('没有可连接的文档')}</small>}
                </div>
              </>}
              {error && <small role="alert">{t(error)}</small>}
            </div>;
          })()}
          {moving ? <select autoFocus aria-label={t('移动到文件夹')} value={item.folderId ?? ''} disabled={busy}
            onChange={event=>void manage(item.id,{op:'move',folderId:event.currentTarget.value || null})}>
            <option value="">{t('未分类')}</option>
            {folders.map(folder=><option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </select> : <button type="button" disabled={busy} onClick={()=>setMoving(true)}>{t('移动到文件夹')}</button>}
          <button type="button" disabled={busy}
            onClick={()=>void manage(item.id,{op:'archive',archived:!(desktop?.archived ?? item.archived)})}>{t(item.archived?'恢复到阅读库':'归档')}</button>
          <button type="button" disabled={busy} className="library-delete" onClick={()=>{
            if (!window.confirm(title + ' · '+t('关联回复')+' '+(item.replyCount ?? 0) + '\n\n' + t('永久删除这篇文档及其疑问、回复和阅读进度？此操作无法撤销。'))) return;
            void manage(item.id,{op:'delete'},()=>{if (item.id===currentId) location.assign('/');});
          }}>{t('永久删除')}</button>
        </div>,document.body)}
      </div>;
    })}
    {!visible.length && <p>{t(documents.length ? '没有符合条件的文档' : '在这里粘贴 Markdown 回答。')}</p>}
  </>;
}

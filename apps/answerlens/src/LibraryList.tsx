import {useState} from 'react';
import {api} from './api';
import type {Translate} from './i18n';

export type LibraryDocument = {id: string; title: string; archived?: boolean; folderId?: string | null; replyCount?:number; questionCount?:number; readPercent?: number};
export type LibraryFolder = {id: string; name: string};
export type LibraryData = {documents: LibraryDocument[]; folders: LibraryFolder[]};

export function LibraryList({t, documents, folders, currentId, currentReadPercent, onChange}: LibraryData & {
  t: Translate; currentId: string; currentReadPercent?: number; onChange: (data: LibraryData) => void;
}) {
  const [archived,setArchived] = useState(false);
  const [folder,setFolder] = useState('all');
  const [creating,setCreating] = useState(false);
  const [name,setName] = useState('');
  const [menu,setMenu] = useState('');
  const [moving,setMoving] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const visible = documents.filter(item => !!item.archived === archived &&
    (folder === 'all' || (item.folderId ?? '') === folder));

  async function update(path: string, data: unknown, done?: () => void) {
    setBusy(true); setError('');
    try {
      onChange(await api(path,data));
      setMenu(''); setMoving(false);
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
    <div className="library-controls">
      <div className="library-views">
        <button type="button" aria-pressed={!archived} onClick={()=>{setArchived(false);setMenu('');}}>{t('阅读中')}</button>
        <button type="button" aria-pressed={archived} onClick={()=>{setArchived(true);setMenu('');}}>{t('已归档')}</button>
      </div>
      <select aria-label={t('筛选文件夹')} value={folder} onChange={event=>{setFolder(event.currentTarget.value);setMenu('');}}>
        <option value="all">{t('全部文件夹')}</option>
        <option value="">{t('未分类')}</option>
        {folders.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      {creating ? <form onSubmit={event=>{
        event.preventDefault();
        if (!busy && name.trim()) void update('/library/folders',{name},()=>{setCreating(false);setName('');});
      }}>
        <input autoFocus aria-label={t('文件夹名称')} value={name} maxLength={80} onChange={event=>setName(event.currentTarget.value)}/>
        <button disabled={busy || !name.trim()} type="submit">{t('创建')}</button>
        <button disabled={busy} type="button" onClick={()=>{setCreating(false);setName('');}}>{t('取消')}</button>
      </form> : <button type="button" disabled={busy} onClick={()=>setCreating(true)}>{t('新建文件夹')}</button>}
    </div>
    {error && <p role="alert">{t(error)}</p>}
    {visible.map(item=>{
      const title = item.title.replace(/\*\*/g,'');
      const percent = (item.id===currentId ? currentReadPercent : undefined) ?? item.readPercent ?? 0;
      const displayPercent = percent === 100 ? 100 : Math.min(99,Math.round(percent));
      return <div className="library-entry" key={item.id}>
        <div className="library-row">
          <a className={item.id===currentId?'left-panel-item active':'left-panel-item'}
            href={'/reader/'+encodeURIComponent(item.id)} title={`${t('已读')} ${displayPercent}%`}
            style={{color:`color-mix(in srgb, var(--al-read) ${percent}%, var(--al-unread))`}} aria-current={item.id===currentId?'page':undefined}>{title}<small style={{display:"block"}}>{t("我的疑问")} {item.questionCount ?? 0} · {t("关联回复")} {item.replyCount ?? 0}</small></a>
          <button type="button" aria-label={t('文档操作') + ': ' + title} aria-expanded={menu===item.id} disabled={busy}
            onClick={()=>{setMenu(menu===item.id?'':item.id);setMoving(false);setError('');}}>⋯</button>
        </div>
        {menu===item.id && <div className="library-actions">
          {moving ? <select autoFocus aria-label={t('移动到文件夹')} value={item.folderId ?? ''} disabled={busy}
            onChange={event=>void manage(item.id,{op:'move',folderId:event.currentTarget.value || null})}>
            <option value="">{t('未分类')}</option>
            {folders.map(folder=><option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </select> : <button type="button" disabled={busy} onClick={()=>setMoving(true)}>{t('移动到文件夹')}</button>}
          <button type="button" disabled={busy}
            onClick={()=>void manage(item.id,{op:'archive',archived:!item.archived})}>{t(item.archived?'恢复到阅读库':'归档')}</button>
          <button type="button" disabled={busy} className="library-delete" onClick={()=>{
            if (!window.confirm(title + ' · '+t('关联回复')+' '+(item.replyCount ?? 0) + '\n\n' + t('永久删除这篇文档及其疑问、回复和阅读进度？此操作无法撤销。'))) return;
            void manage(item.id,{op:'delete'},()=>{if (item.id===currentId) location.assign('/');});
          }}>{t('永久删除')}</button>
        </div>}
      </div>;
    })}
    {!visible.length && <p>{t(documents.length ? '没有符合条件的文档' : '复制回答后按 Caps Lock + P，或在这里粘贴。')}</p>}
  </>;
}

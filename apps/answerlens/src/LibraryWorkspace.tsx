import {LibraryRelationships} from './LibraryRelationships';
import {useEffect, useState, type DragEvent} from 'react';
import {LibraryList, type LibraryData, type LibraryFolder} from './LibraryList';
import {api} from './api';
import type {Translate} from './i18n';

const views = {all:'全部文档',recent:'最近阅读',relationships:'按关系查看',unfiled:'未分类',archived:'已归档'} as const;
const entityType = 'application/x-answerlens-folder';
const testApp = import.meta.env?.VITE_ANSWERLENS_TEST === '1';
const documentType = 'application/x-answerlens-documents';

export function LibraryWorkspace({t, documents, folders, onChange}: LibraryData & {t:Translate;onChange:(data:LibraryData)=>void}) {
  const [view,setView] = useState(()=>localStorage.getItem('al-library-view') || 'all');
  const [sort,setSort] = useState(()=>localStorage.getItem('al-library-sort') || 'recent');
  const [expanded,setExpanded] = useState<string[]>(()=>{
    try { return JSON.parse(localStorage.getItem('al-library-expanded') || '[]'); } catch { return []; }
  });
  const [selected,setSelected] = useState<string[]>([]);
  const [anchor,setAnchor] = useState('');
  const [hover,setHover] = useState<string|null>(null);
  const [menu,setMenu] = useState('');
  const [editing,setEditing] = useState<{id?:string; parentId:string|null; name:string}|null>(null);
  const [moving,setMoving] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [importing,setImporting] = useState(false);
  const [importError,setImportError] = useState('');
  const [paste,setPaste] = useState('');
  const [title,setTitle] = useState<string|null>(null);
  const [destination,setDestination] = useState<string|null>(null);
  const folder = folders.find(item=>item.id===view);
  const active = folder?.id ?? (Object.hasOwn(views,view) ? view : 'all');
  const archived = active==='archived';

  useEffect(()=>localStorage.setItem('al-library-view',view),[view]);
  useEffect(()=>localStorage.setItem('al-library-sort',sort),[sort]);
  useEffect(()=>localStorage.setItem('al-library-expanded',JSON.stringify(expanded)),[expanded]);

  function choose(id:string) {
    setView(id);setSelected([]);setAnchor('');setDestination(null);setMenu('');
  }
  function contains(id:string, candidate?:string|null) {
    const seen = new Set<string>();
    while (candidate && !seen.has(candidate)) {
      if (candidate===id) return true;
      seen.add(candidate);
      candidate=folders.find(item=>item.id===candidate)?.parentId;
    }
    return false;
  }
  function path(item:LibraryFolder) {
    const names = [item.name];
    const seen = new Set([item.id]);
    let parent = folders.find(candidate=>candidate.id===item.parentId);
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);names.unshift(parent.name);
      const id = parent.parentId;
      parent=folders.find(candidate=>candidate.id===id);
    }
    return names.join(' / ');
  }
  const visible = documents.filter(doc=>!!doc.archived===archived &&
    (folder ? contains(folder.id,doc.folderId) : active==='unfiled' ? !doc.folderId : active==='recent' ? !!doc.lastOpenedAt : true))
    .sort((a,b)=>{
      if (sort==='title') return a.title.localeCompare(b.title);
      const created=(b.createdAt ?? b.id).localeCompare(a.createdAt ?? a.id);
      return sort==='created' ? created : (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? '') || created;
    });

  const visibleSelection = selected.filter(id=>visible.some(item=>item.id===id));

  async function update(endpoint:string, data:unknown, done?:()=>void) {
    if (busy) return;
    setBusy(true);setError('');
    try { onChange(await api(endpoint,data));done?.(); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  function batch(ids:string[], action:object) {
    return update('/library/documents',{ids,...action},()=>{setSelected([]);setAnchor('');});
  }
  function drop(event:DragEvent, parentId:string|null) {
    event.preventDefault();event.stopPropagation();setHover(null);
    const id = event.dataTransfer.getData(entityType);
    const ids = event.dataTransfer.getData(documentType);
    if (id && !contains(id,parentId)) void update('/library/folders',{op:'move',id,parentId});
    if (ids) {
      try { void batch(JSON.parse(ids),{op:'move',folderId:parentId}); } catch { return; }
    }
  }
  function target(id:string|null, allowFolder=true) {
    return {
      'data-drop':hover===(id ?? 'root'),
      onDragOver:(event:DragEvent)=>{
        const types=event.dataTransfer.types;
        if (!types.includes(documentType) && !(allowFolder && types.includes(entityType))) return;
        event.preventDefault();event.dataTransfer.dropEffect='move';setHover(id ?? 'root');
      },
      onDragLeave:()=>setHover(null),
      onDrop:(event:DragEvent)=>drop(event,id),
    };
  }
  function editor() {
    if (!editing) return null;
    return <form onSubmit={event=>{
      event.preventDefault();
      if (!editing.name.trim()) return;
      void update('/library/folders',{op:editing.id?'rename':'create',...editing},()=>{
        if (editing.parentId) setExpanded(old=>[...new Set([...old,editing.parentId!])]);
        setEditing(null);
      });
    }}>
      <input autoFocus aria-label={t('文件夹名称')} placeholder={t('文件夹名称')} value={editing.name} maxLength={80}
        readOnly={busy} onFocus={event=>event.currentTarget.select()} onChange={event=>setEditing({...editing,name:event.currentTarget.value})}
        onBlur={()=>{if(!busy)setEditing(null);}}
        onKeyDown={event=>{if(event.key==='Escape' && !busy)setEditing(null);}}/>
    </form>;
  }
  function tree(parentId:string|null, seen=new Set<string>()) {
    return folders.filter(item=>(item.parentId ?? null)===parentId && !seen.has(item.id))
      .sort((a,b)=>(a.order ?? 0)-(b.order ?? 0)).map(item=>{
        const open=expanded.includes(item.id);
        const hasChildren=folders.some(child=>child.parentId===item.id);
        const rename=()=>{setMenu('');setEditing({id:item.id,parentId,name:item.name});};
        return <div key={item.id} className="folder-branch">
          <div className="folder-row" {...target(item.id)} onContextMenu={event=>{event.preventDefault();setMenu(item.id);}}>
            {hasChildren ? <button type="button" aria-expanded={open} aria-label={item.name} onClick={()=>setExpanded(old=>open?old.filter(id=>id!==item.id):[...old,item.id])}>{open?'▾':'▸'}</button> : <span/>}
            {editing?.id===item.id ? editor() : <button className="folder-name" type="button" draggable aria-current={active===item.id?'page':undefined}
              onDragStart={event=>{event.dataTransfer.setData(entityType,item.id);event.dataTransfer.effectAllowed='move';}}
              onClick={()=>choose(item.id)} onDoubleClick={rename} onKeyDown={event=>{if(event.key==='F2'){event.preventDefault();rename();}}}>{item.name}</button>}
            <small>{documents.filter(doc=>!doc.archived && contains(item.id,doc.folderId)).length}</small>
            <button type="button" aria-label={t('文件夹操作')} aria-expanded={menu===item.id} onClick={()=>setMenu(menu===item.id?'':item.id)}>⋯</button>
          </div>
          {menu===item.id && <div className="library-actions" onKeyDown={event=>{if(event.key==='Escape')setMenu('');}}>
            <button onClick={()=>{setMenu('');setEditing({parentId:item.id,name:''});setExpanded(old=>[...new Set([...old,item.id])]);}}>{t('新建子文件夹')}</button>
            <button onClick={rename}>{t('重命名')}</button>
            {moving===item.id ? <select aria-label={t('移动到文件夹')} defaultValue={item.parentId ?? ''} onChange={event=>void update('/library/folders',{op:'move',id:item.id,parentId:event.target.value || null},()=>{setMoving('');setMenu('');})}>
              <option value="">{t('顶层')}</option>
              {folders.filter(candidate=>!contains(item.id,candidate.id)).map(candidate=><option key={candidate.id} value={candidate.id}>{path(candidate)}</option>)}
            </select> : <button onClick={()=>setMoving(item.id)}>{t('移动到文件夹')}</button>}
            <button onClick={()=>{
              const docs=documents.filter(doc=>doc.folderId===item.id).length;
              const children=folders.filter(child=>child.parentId===item.id).length;
              if(window.confirm(item.name+' · '+t('文档')+' '+docs+' · '+t('子文件夹')+' '+children+'\n'+t('删除文件夹并将内容移到上一级？')))
                void update('/library/folders',{op:'delete',id:item.id},()=>choose(active===item.id?(item.parentId ?? 'all'):active));
            }}>{t('删除文件夹')}</button>
          </div>}
          {open && <div className="folder-children">{tree(item.id,new Set([...seen,item.id]))}</div>}
          {!editing?.id && editing?.parentId===item.id && editor()}
        </div>;
      });
  }
  const markdownTitle = /^#{1,6}\s+(.+)$/m.exec(paste)?.[1]?.replace(/^\*\*|\*\*$/g,'').slice(0,200) ?? '';
  return <main className="library-workspace">
    <nav className="library-navigation" aria-label={t('阅读库')}>
      {Object.entries(views).map(([id,label])=><button key={id} type="button" aria-current={active===id?'page':undefined}
        {...(id==='unfiled'?target(null,false):id==='all'?target(null):{})} onClick={()=>choose(id)}>{t(label)}</button>)}
      <div className="folder-heading" {...target(null)}><h2>{t('文件夹')}</h2>
        <button type="button" onClick={()=>{setMenu('');setEditing({parentId:null,name:''});}}>{t('新建文件夹')}</button>
      </div>
      {editing && !editing.id && !editing.parentId && editor()}
      {tree(null)}
    </nav>
    <section className="library-results">
      <header><h1>{folder ? path(folder) : t(views[active as keyof typeof views])}</h1>{active!=='relationships' && <small>{visible.length} {t('文档')}</small>}
        <select aria-label={t('排序')} value={sort} onChange={event=>{setSort(event.target.value);setSelected([]);setAnchor('');}}>
          <option value="recent">{t('最近阅读')}</option><option value="created">{t('导入时间')}</option><option value="title">{t('文档标题')}</option>
        </select>
      </header>
      {error && <p role="alert">{t(error)}</p>}
      {visibleSelection.length>0 && <div className="library-batch">
        <small>{visibleSelection.length} {t('已选文档')}</small>
        <select aria-label={t('移动到文件夹')} value="" onChange={event=>{
          if(event.target.value) void batch(visibleSelection,{op:'move',folderId:event.target.value==='unfiled'?null:event.target.value});
        }}>
          <option value="">{t('移动到文件夹')}</option><option value="unfiled">{t('未分类')}</option>
          {folders.map(item=><option key={item.id} value={item.id}>{path(item)}</option>)}
        </select>
        <button disabled={busy} onClick={()=>void batch(visibleSelection,{op:'archive',archived:!archived})}>{t(archived?'恢复到阅读库':'归档')}</button>
        <button onClick={()=>{setSelected([]);setAnchor('');}}>{t('取消')}</button>
      </div>}
      {active==='relationships' ? <LibraryRelationships t={t} documents={visible}/> : <LibraryList t={t} sequenceDocuments={documents} documents={visible} folders={folders} currentId="" onChange={onChange}
        desktop={{selected:visibleSelection,archived,select:(id,range)=>{
          const first=visible.findIndex(item=>item.id===anchor), last=visible.findIndex(item=>item.id===id);
          if(range && first>=0) setSelected(visible.slice(Math.min(first,last),Math.max(first,last)+1).map(item=>item.id));
          else {setSelected(old=>old.includes(id)?old.filter(value=>value!==id):[...old,id]);setAnchor(id);}
        }}}/>}
      <form className="library-import" onSubmit={async event=>{
        event.preventDefault();
        if (busy || importing || !paste.trim()) return;
        if (testApp) {setImporting(true);setImportError('');}
        else {setBusy(true);setError('');}
        const signal = testApp ? AbortSignal.timeout(12_000) : undefined;
        try {
          const value=await api('/register',{kind:'text',input:paste,title:(title ?? markdownTitle).trim(),folderId:(destination ?? folder?.id) || null},signal);
          location.href='/reader/'+encodeURIComponent(value.id);
        } catch(error) {
          const message = signal?.aborted
            ? '导入超时。请先在「全部文档」确认是否已保存，再重试。'
            : (error as Error).message;
          if (testApp) setImportError(message);
          else setError(message);
        } finally {
          if (testApp) setImporting(false);
          else setBusy(false);
        }
      }}>
        <h2>{t('导入 Markdown')}</h2>
        <textarea aria-label={t('粘贴 Markdown 回答')} placeholder={t('在这里粘贴回答…')} value={paste} onChange={event=>setPaste(event.target.value)}/>
        {paste.trim() && <>
          <label>{t('文档标题')} <input maxLength={200} value={title ?? markdownTitle} onChange={event=>setTitle(event.target.value)}/></label>
          <label>{t('保存到')} <select value={destination ?? folder?.id ?? ''} onChange={event=>setDestination(event.target.value)}>
            <option value="">{t('未分类')}</option>{folders.map(item=><option key={item.id} value={item.id}>{path(item)}</option>)}
          </select></label>
        </>}
        <button type="submit" className="primary" disabled={busy || importing || !paste.trim()}>
          {t(importing ? '正在导入…' : '开始阅读')}
        </button>
        {importError && <p role="alert">{t(importError)}</p>}
      </form>
    </section>
  </main>;
}

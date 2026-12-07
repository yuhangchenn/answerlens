import {localReadingDefault} from './preferences';
import {isHeatBlock} from './useReadingEstimate';
import {useEffect,useMemo,useRef,useState} from 'react';
import {eligibleBlocks,modelsFor,indexBlock,signature,selectedChanges,unreadRanges,intervalRanges,applyIntervals} from './reading.js';
import {api} from './api';

type BlockProgress = { read: number; total: number };

const NAME='answerlens-unread';
const mermaidStop = '[data-diagram-block="mermaid"]';
export const chapterStartParam = 'chapter-start';

const standardReadingKeys = {advance:'j', previous:'k', toggle:'r', nextUnread:'n', markEarlier:'shift+r', ask:'q', notationSearch:'meta+f', previousUnread:'shift+n', askDocument:'shift+q'};
export const defaultReadingKeys:typeof standardReadingKeys = {
  ...standardReadingKeys,
  ...JSON.parse(localReadingDefault('answerlens-reading-shortcuts') ?? '{}'),
};
export type ReadingKeys = typeof defaultReadingKeys;
export const readingKeysStorage = 'answerlens-reading-shortcuts';

export function loadReadingKeys(): ReadingKeys {
  try {
    const saved = JSON.parse(localStorage.getItem(readingKeysStorage) ?? 'null');
    if (!saved) return defaultReadingKeys;
    const keys = {...defaultReadingKeys};
    const used = new Set<string>();
    function assign(action: keyof ReadingKeys, value: unknown) {
      if (typeof value !== 'string' || used.has(value) ||
          (!/^(shift\+)?[a-z0-9]$/.test(value) && !(action === 'notationSearch' && value === 'meta+f'))) return false;
      keys[action] = value;
      used.add(value);
      return true;
    }
    for (const action of ['advance','previous','toggle','nextUnread','markEarlier'] as const) {
      if (!assign(action, saved[action])) return defaultReadingKeys;
    }
    const additions = ['notationSearch','ask','previousUnread','askDocument'] as const;
    const missing = additions.filter(action=>!assign(action,saved[action]));
    const alternatives = {notationSearch:[],ask:['shift+q'],previousUnread:['p'],askDocument:['g']};
    for (const action of missing) {
      [defaultReadingKeys[action], ...alternatives[action], ...'abcdefghijklmnopqrstuvwxyz']
        .some(key=>assign(action,key));
    }
    return keys;
  } catch {}
  return defaultReadingKeys;
}

export function formatReadingKey(key: string) {
  if (key === 'meta+f') return '⌘F';
  return key.replace('shift+', 'Shift + ').replace(/[a-z0-9]$/, letter=>letter.toUpperCase());
}

export function readingKey(event: KeyboardEvent, allowNotationCommand = false) {
  const digit = event.shiftKey && /^Digit[0-9]$/.test(event.code) ? event.code.slice(-1) : null;
  const key = digit ?? event.key.toLowerCase();
  if (allowNotationCommand && key === 'f' && event.metaKey && !event.ctrlKey && !event.altKey &&
      !event.shiftKey && !event.isComposing && event.keyCode !== 229) return 'meta+f';
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.keyCode === 229 ||
      !/^[a-z0-9]$/.test(key)) return null;
  return event.shiftKey ? 'shift+' + key : key;
}

export function useReading(doc:any,container:any,onProgress:(p:any)=>void, keys: ReadingKeys, centerCursor: boolean, cursorInset: number, automatic:boolean, heatRatios:ReadonlyMap<string,number>, progressOff:boolean) {
  const pendingChapter = useRef<string | null>(null);
  const heatRef=useRef({automatic,heatRatios,progressOff});
  heatRef.current={automatic,heatRatios,progressOff};
  const centerCursorRef = useRef(centerCursor);
  centerCursorRef.current = centerCursor;
  const cursorInsetRef = useRef(cursorInset);
  cursorInsetRef.current = cursorInset;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const models=useRef<any[]>([]),saved=useRef<any>(null),queue=useRef<any[]>([]),working=useRef(false);
  const docRef=useRef(doc),update=useRef(onProgress),valid=useRef(true),baseline=useRef('');
  const [selected,setSelected]=useState<any>(null),[readPercent,setReadPercent]=useState(0),[status,setStatus]=useState(''),[ready,setReady]=useState(false);
  const [coverage,setCoverage]=useState<{id:string;hash:string;blocks:Map<string,BlockProgress>} | null>(null);
  const selectReadingBlock = useRef<(block: Element) => void>(() => {});
  const liveProgress = useRef(new Map<string, BlockProgress>());
  docRef.current=doc;update.current=onProgress;
  function refreshModels() {
    const article=container.current?.querySelector('article[data-doc-text-root]');
    if(!article || !baseline.current)return;
    const blocks=eligibleBlocks(article);
    if(signature(blocks)!==baseline.current){valid.current=false;setSelected(null);setStatus('正文发生变化，请重新打开文档');return;}
    const hashes=new Map(models.current.map(model=>[model.blockId,model.textHash]));
    models.current=blocks.map(block=>({...indexBlock(block),textHash:hashes.get(block.dataset.blockId)}));
  }
  function markerKey(current:any){return 'answerlens-highlights:'+current.id+':'+current.documentHash;}
  function markerBlocks(current:any):Record<string,{hash:string;ranges:number[][]}> {
    try{return JSON.parse(localStorage.getItem(markerKey(current)) || '{}') || {};}catch{return {};}
  }
  function toggleMarker(){
    const current=docRef.current, selection=saved.current;
    if(!current || !selection || selection.hash!==current.documentHash || !valid.current)return;
    const marked=markerBlocks(current);
    const covered=selection.changes.every((c:any)=>marked[c.blockId]?.hash===c.textHash &&
      marked[c.blockId].ranges.some(([a,b])=>a<=c.start && b>=c.end));
    for(const c of selection.changes){
      const old=marked[c.blockId];
      const ranges=applyIntervals(old?.hash===c.textHash?old.ranges:[],c.start,c.end,!covered);
      if(ranges.length)marked[c.blockId]={hash:c.textHash,ranges};else delete marked[c.blockId];
    }
    localStorage.setItem(markerKey(current),JSON.stringify(marked));clearSelection();paint();
  }
  function paint() {
    const current=docRef.current;if(!current || !(globalThis as any).Highlight || !(globalThis.CSS as any)?.highlights)return;
    refreshModels();
    const highlight=new (globalThis as any).Highlight();highlight.priority=-100;let total=0,read=0;
    const markers=new (globalThis as any).Highlight(), marked=markerBlocks(current);
    const blocks = new Map<string,BlockProgress>();
    for(const model of models.current) {
      const marker=marked[model.blockId];
      const markedRanges=valid.current && marker?.hash===model.textHash ? marker.ranges : [];
      for(const range of intervalRanges(model,markedRanges,true))markers.add(range);
      const prior=current.progress?.blocks?.[model.blockId];
      let ranges=prior?.textHash===model.textHash && prior.textLength===model.textLength ? prior.readRanges : [];
      if(current.progress?.legacyReadBlocks?.includes(model.blockId))ranges=[[0,model.textLength]];
      for(const op of queue.current)for(const change of op.changes)if(change.blockId===model.blockId && change.textHash===model.textHash)
        ranges=applyIntervals(ranges,change.start,change.end,op.isRead);
      const blockRead = ranges.reduce((sum:number,[a,b]:number[])=>sum+b-a,0);
      blocks.set(model.blockId, {read:blockRead, total:model.textLength});
      total+=model.textLength;read+=blockRead;
      // Formula strokes are CSS borders. Give each formula a single inherited color.
      for (const segment of model.segments) {
        if (!segment.atom) continue;
        if (segment.node.dataset.mathDisplay === 'true') {
          segment.node.toggleAttribute('data-answerlens-math-marker',
            markedRanges.some(([start,end])=>start<=segment.start && end>=segment.end));
        }
        const isRead = ranges.some(([start,end]: number[]) => start <= segment.start && end >= segment.end);
        segment.node.toggleAttribute('data-answerlens-math-unread', valid.current && !heatRef.current.automatic && !isRead);
      }
      if(valid.current && !heatRef.current.automatic)for(const range of unreadRanges(model,ranges))highlight.add(range);
    }
    (CSS as any).highlights.set("answerlens-marker",markers);
    liveProgress.current = blocks;
    setCoverage({id:current.id,hash:current.documentHash,blocks});
    (CSS as any).highlights.set(NAME,highlight);setReadPercent(total?Math.min(100,read/total*100):0);
  }
  async function flush() {
    if(working.current || !docRef.current || !valid.current)return;
    working.current=true;const active=docRef.current;
    try {
      while(queue.current.length && docRef.current?.id===active.id) {
        setStatus('正在保存阅读进度…');const op=queue.current[0];
        const progress=await api(`/documents/${active.id}/progress`,{...op,op:'mark',documentHash:active.documentHash});
        if(docRef.current?.id!==active.id)return;
        queue.current.shift();docRef.current={...docRef.current,progress};update.current(progress);paint();
      }
      setStatus('阅读进度已保存');
    } catch(error:any){
      pendingChapter.current = null;
      setStatus('进度未保存 · '+error.message+'；点击重试');
    }
    finally{working.current=false;}
    const destination = pendingChapter.current;
    if (destination && valid.current && docRef.current?.id === active.id && !queue.current.length) {
      window.location.assign(destination);
    }
  }
  function clearSelection() {
    saved.current = null;
    setSelected(null);
    window.getSelection()?.removeAllRanges();
  }
  function mark(isRead:boolean) {
    const selection=saved.current,current=docRef.current;
    if(!selection || !current || !valid.current || selection.hash!==current.documentHash)return;
    markRanges(selection.changes, isRead);
  }
  function markRanges(changes: any[], isRead: boolean) {
    if (heatRef.current.automatic) return;
    if (!changes.length || !valid.current) return;
    const article=container.current?.querySelector('article[data-doc-text-root]');
    if(!article || signature(eligibleBlocks(article))!==baseline.current) {
      valid.current=false;setSelected(null);paint();setStatus('正文发生变化，请重新打开文档');return;
    }
    queue.current.push({changes:changes.map(change=>({...change})),isRead});paint();flush();
  }
  function markBlocks(blockIds: string[], isRead: boolean) {
    const included = new Set(blockIds);
    const changes = models.current.filter(block=>included.has(block.blockId) && block.textLength > 0)
      .map(({blockId, textHash, textLength})=>({blockId, textHash, textLength, start:0, end:textLength}));
    markRanges(changes, isRead);
  }
  useEffect(()=>{paint();},[doc?.progress]);
  useEffect(()=>{
    if(!doc)return;
    let disposed=false,timer:any,busy=false,again=false,initialized=false;
    const id=doc.id;valid.current=true;models.current=[];queue.current=[];saved.current=null;baseline.current='';pendingChapter.current=null;setSelected(null);setReady(false);setStatus('');
    const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(rebuild,80);});
    async function rebuild() {
      if(disposed)return;if(busy){again=true;return;}busy=true;
      try {
        const article=container.current?.querySelector('article[data-doc-text-root]');if(!article)return;
        const blocks=eligibleBlocks(article),next=signature(blocks);
        if (!blocks.length && !article.querySelector(mermaidStop) && !new URLSearchParams(location.search).has(chapterStartParam)) return;
        if(initialized && next!==baseline.current){valid.current=false;paint();setSelected(null);setStatus('正文发生变化，请重新打开文档');return;}
        const nextModels=await modelsFor(blocks);if(disposed)return;models.current=nextModels;
        if(!initialized) {
          baseline.current=next;initialized=true;
          const descriptors=nextModels.filter((m:any)=>m.textLength).map(({blockId,textHash,textLength}:any)=>({blockId,textHash,textLength}));
          const progress=await api(`/documents/${id}/progress`,{op:'load',documentHash:doc.documentHash,descriptors});
          if(disposed)return;docRef.current={...docRef.current,progress};update.current(progress);setReady(true);observer.observe(article,{subtree:true,childList:true,characterData:true});
        }
        paint();
      }catch(error:any){if(!disposed)setStatus('进度未载入 · '+error.message);}
      finally{busy=false;if(again&&!disposed){again=false;rebuild();}}
    }
    function capture() {
      if(!valid.current)return;const selection=getSelection(),article=container.current?.querySelector('article[data-doc-text-root]');
      if(!article || !selection?.rangeCount || selection.isCollapsed)return;
      refreshModels();if(!valid.current)return;
      try {const range=selection.getRangeAt(0),changes=selectedChanges(range,models.current,article);
        if (changes.length) {
          const rect = range.getBoundingClientRect();
          const next = {
            changes, text: range.toString(), hash: doc.documentHash,
            anchor: { x: (rect.left + rect.right) / 2 + window.scrollX,
                      top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY },
          };
          saved.current = next;
          setSelected(next);
        }
      }catch{}
    }
    function reset(event:PointerEvent) {
      const target=event.target as Element,article=container.current?.querySelector('article[data-doc-text-root]');
      if(target instanceof Element && article?.contains(target) && target.closest('[data-block-id]') && !target.closest('button,input,textarea')){saved.current=null;setSelected(null);}
    }
    function key(event:KeyboardEvent){if(event.key==='Escape'){saved.current=null;setSelected(null);}}
    function beforeUnload(event:BeforeUnloadEvent){if(queue.current.length||working.current){event.preventDefault();event.returnValue='';}}
    window.addEventListener('selectionchange',capture,true);window.addEventListener('pointerup',capture,true);window.addEventListener('mouseup',capture,true);
    window.addEventListener('pointerdown',reset,true);window.addEventListener('keydown',key,true);window.addEventListener('beforeunload',beforeUnload);
    if(!(globalThis as any).Highlight || !(CSS as any)?.highlights)setStatus('请使用新版浏览器以启用阅读配色');else timer=setTimeout(rebuild,50);
    return()=>{disposed=true;clearTimeout(timer);observer.disconnect();(globalThis.CSS as any)?.highlights?.delete(NAME);(globalThis.CSS as any)?.highlights?.delete("answerlens-marker");
      for (const model of models.current) {
        for (const segment of model.segments) {
          if (!segment.atom) continue;
          segment.node.removeAttribute('data-answerlens-math-unread');
          segment.node.removeAttribute('data-answerlens-math-marker');
        }
      }
      window.removeEventListener('selectionchange',capture,true);window.removeEventListener('pointerup',capture,true);window.removeEventListener('mouseup',capture,true);
      window.removeEventListener('pointerdown',reset,true);window.removeEventListener('keydown',key,true);window.removeEventListener('beforeunload',beforeUnload);};
  },[doc?.id,doc?.documentHash]);
  useEffect(() => {
    if (!ready || !doc) return;
    let currentId: string | undefined;
    let indicator: HTMLElement | undefined;
    let diagramSize: ResizeObserver | undefined;
    let scrollingUntil = 0;

    function finishScroll() {
      scrollingUntil = 0;
    }

    function readingScrollBehavior(): ScrollBehavior {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        finishScroll();
        return 'instant';
      }
      // Keep the cursor authoritative until the native animation arrives.
      scrollingUntil = performance.now() + 800;
      return 'smooth';
    }

    function revealBlock(block: HTMLElement) {
      block.scrollIntoView({block: 'start', behavior: readingScrollBehavior()});
    }


    function readingStops() {
      const article: HTMLElement | null = container.current?.querySelector('article[data-doc-text-root]') ?? null;
      const textIds = new Map<HTMLElement,string>();
      for (const model of models.current) {
        if (model.textLength > 0) textIds.set(model.block,model.blockId);
      }
      return Array.from(article?.querySelectorAll<HTMLElement>('[data-block-id], ' + mermaidStop) ?? [])
        .flatMap(block => {
          if (block.closest('[data-section-folded]')) return [];
          const diagram = block.matches(mermaidStop) &&
            !block.closest('[hidden], [aria-hidden="true"], [data-print-hide], .diagram-replaced');
          const blockId = textIds.get(block);
          return diagram || blockId ? [{block,diagram,blockId}] : [];
        });
    }

    function readingViewportTop() {
      return Math.max(0, document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0);
    }

    function scrollReadingBlock(block: HTMLElement, center: boolean) {
      const rect = block.getBoundingClientRect();
      const viewportTop = readingViewportTop();
      const height = Math.max(0, window.innerHeight - viewportTop);
      const midpoint = (rect.top + rect.bottom) / 2;
      const inset = height * cursorInsetRef.current;
      const upper = viewportTop + inset;
      const lower = viewportTop + height - inset;
      if (!center && midpoint >= upper && midpoint <= lower) {
        if (performance.now() < scrollingUntil) {
          window.scrollTo({top:window.scrollY, behavior:'instant'});
          finishScroll();
        }
        return;
      }
      const desired = center ? viewportTop + height / 2 : upper;
      const offset = midpoint - desired;
      if (Math.abs(offset) >= 1) window.scrollBy({top: offset, behavior: readingScrollBehavior()});
    }

    function moveIndicator(block: HTMLElement) {
      currentId = block.dataset.blockId;
      indicator?.removeAttribute('data-reading-current');
      diagramSize?.disconnect();
      indicator = block;
      indicator.setAttribute('data-reading-current', '');
      if (block.matches(mermaidStop)) {
        scrollReadingBlock(block, true);
        let height = block.getBoundingClientRect().height;
        diagramSize = new ResizeObserver(() => {
          const nextHeight = block.getBoundingClientRect().height;
          if (indicator === block && nextHeight !== height) scrollReadingBlock(block, true);
          height = nextHeight;
        });
        diagramSize.observe(block);
      } else if (centerCursorRef.current) scrollReadingBlock(block, false);
    }

    const arrival = new URL(location.href);
    if (arrival.searchParams.has(chapterStartParam)) {
      arrival.searchParams.delete(chapterStartParam);
      history.replaceState(history.state, '', arrival);
      window.scrollTo({top:0, behavior:'instant'});
      const first = readingStops()[0];
      if (first) {
        if (!centerCursorRef.current && !first.diagram) first.block.scrollIntoView({block:'start', behavior:'instant'});
        moveIndicator(first.block);
      }
    }

    selectReadingBlock.current = block => {
      refreshModels();
      if (!valid.current) return;
      const model = models.current.find(model => model.block === block && model.textLength > 0);
      if (model) moveIndicator(model.block);
    };

    function onShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
          event.metaKey || event.ctrlKey || event.altKey || !valid.current || !baseline.current) return;
      const key = readingKey(event);
      const action = Object.entries(keysRef.current).find(([, binding]) => binding === key)?.[0];
      if (!action || action === 'ask' || action === 'askDocument' || action === 'notationSearch') return;
      if (heatRef.current.progressOff && (action==='nextUnread' || action==='previousUnread')) return;
      const excluded = 'input, textarea, select, [contenteditable], [role="textbox"], dialog, [role="dialog"], .notes-panel, .settings';
      if ([event.target, document.activeElement].some(
        target => target instanceof Element && target.closest(excluded)
      ) || window.getSelection()?.isCollapsed === false) return;

      refreshModels();
      if (!valid.current) return;
      const blocks = readingStops();
      const headerBottom = readingViewportTop();
      const visible = (block: (typeof blocks)[number]) => {
        const rect = block.block.getBoundingClientRect();
        return rect.bottom > headerBottom && rect.top < window.innerHeight;
      };
      const isRead = (id: string | undefined, block?:HTMLElement) => {
        if (!id) return true;
        if (heatRef.current.automatic) return !block || !isHeatBlock(block) || (heatRef.current.heatRatios.get(id) ?? 0)>=1;
        const progress = liveProgress.current.get(id);
        return !!progress && progress.read >= progress.total;
      };
      const tracked = blocks.findIndex(({block}) => block === indicator ||
        (currentId !== undefined && block.dataset.blockId === currentId));
      const floor = action === 'advance' ? Math.max(0, tracked) : 0;
      let index = tracked >= 0 && (visible(blocks[tracked]) || performance.now() < scrollingUntil) ? tracked : -1;
      if (index < 0) index = blocks.findIndex((block, position) =>
        position >= floor && visible(block) && !isRead(block.blockId,block.block));
      if (index < 0) index = blocks.findIndex((block, position) => position >= floor && visible(block));
      if (index < 0 && action === 'advance' && tracked >= 0) {
        event.preventDefault();
        if (centerCursorRef.current || blocks[tracked].diagram) moveIndicator(blocks[tracked].block);
        else revealBlock(blocks[tracked].block);
        return;
      }
      if (index < 0) return;
      if (heatRef.current.automatic && (action === 'toggle' || action === 'markEarlier')) return;

      event.preventDefault();
      if (pendingChapter.current) return;
      const current = docRef.current;
      const adjacent = current?.ancestors?.length ? undefined
        : action === 'advance' && index === blocks.length - 1 ? current?.sequence?.next
        : action === 'previous' && index === 0 ? current?.sequence?.previous : undefined;
      const id = blocks[index].blockId;
      if (adjacent) {
        pendingChapter.current = '/reader/' + encodeURIComponent(adjacent.id) + '?' + chapterStartParam;
        if (action === 'advance' && id) markBlocks([id], true);
        if (valid.current) void flush();
        else pendingChapter.current = null;
        return;
      }
      if (action === 'advance') {
        if (id) markBlocks([id], true);
        index = Math.min(index + 1, blocks.length - 1);
      } else if (action === 'previous') {
        index = Math.max(0, index - 1);
      } else if (action === 'nextUnread') {
        const next = blocks.findIndex((block, position) => position > index && !isRead(block.blockId,block.block));
        if (next >= 0) index = next;
      } else if (action === 'previousUnread') {
        const previous = blocks.findLastIndex((block, position) => position < index && !isRead(block.blockId,block.block));
        if (previous < 0) return;
        index = previous;
      } else if (action === 'markEarlier') {
        markBlocks(blocks.slice(0, index).flatMap(({blockId}) => blockId ? [blockId] : []), true);
      } else if (id) {
        markBlocks([id], !isRead(id));
      }

      const target = blocks[index];
      moveIndicator(target.block);
      if (!target.diagram && !centerCursorRef.current && !visible(target)) {
        revealBlock(target.block);
      }
    }
    window.addEventListener('keydown', onShortcut);
    window.addEventListener('scrollend', finishScroll);
    window.addEventListener('wheel', finishScroll, {passive:true});
    window.addEventListener('touchstart', finishScroll, {passive:true});
    return () => {
      selectReadingBlock.current = () => {};
      window.removeEventListener('keydown', onShortcut);
      window.removeEventListener('scrollend', finishScroll);
      window.removeEventListener('wheel', finishScroll);
      window.removeEventListener('touchstart', finishScroll);
      diagramSize?.disconnect();
      indicator?.removeAttribute('data-reading-current');
    };
  }, [doc?.id, doc?.documentHash, ready]);
  useEffect(()=>{if (ready) paint();},[automatic,ready]);
  useEffect(()=>{
    if (!automatic || !ready) return;
    const painted:HTMLElement[]=[];
    for (const model of models.current) {
      if (!isHeatBlock(model.block)) continue;
      model.block.style.setProperty('--al-dwell',String((heatRatios.get(model.blockId) ?? 0)*100)+'%');
      model.block.setAttribute('data-reading-heat','');
      painted.push(model.block);
    }
    return ()=>{
      for (const block of painted) {
        block.style.removeProperty('--al-dwell');
        block.removeAttribute('data-reading-heat');
      }
    };
  },[automatic,ready,coverage,heatRatios]);
  const manualProgress = coverage && coverage.id===doc?.id && coverage.hash===doc?.documentHash ? coverage.blocks : undefined;
  const blockProgress=useMemo(()=>{
    if (!automatic || !manualProgress) return manualProgress;
    const result=new Map<string,BlockProgress>();
    for (const model of models.current) {
      const saved=manualProgress.get(model.blockId);
      if (saved && isHeatBlock(model.block)) {
        result.set(model.blockId,{total:saved.total,read:saved.total*(heatRatios.get(model.blockId) ?? 0)});
      }
    }
    return result;
  },[automatic,manualProgress,heatRatios]);
  const automaticPercent=useMemo(()=>{
    let read=0,total=0;
    for (const progress of blockProgress?.values() ?? []) {
      read+=progress.read;
      total+=progress.total;
    }
    return total ? 100*read/total : 0;
  },[blockProgress]);
  const displayPercent=automatic ? automaticPercent : readPercent;
  return {selected,percent:automatic && displayPercent<100 ? Math.min(99,Math.round(displayPercent)) : Math.round(displayPercent),readPercent:displayPercent,blockProgress,status,ready,toggleMarker,mark,markBlocks,selectBlock:(block: Element) => selectReadingBlock.current(block),clearSelection,retry:flush};
}

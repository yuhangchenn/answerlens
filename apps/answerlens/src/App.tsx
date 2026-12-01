import {openPdf, pdfStorage, PdfPages, type OpenPdf, type PdfFile} from './PdfPane';
import {LibraryWorkspace} from './LibraryWorkspace';
import {LibraryList, type LibraryData, type LibraryDocument, type LibraryFolder} from './LibraryList';
import {translate,type Language,type Translate} from './i18n';
import {createPortal} from 'react-dom';
import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Viewer,type ViewerHandle} from '@plannotator/ui/components/Viewer';
import {parseMarkdownToBlocks} from '@plannotator/ui/utils/parser';
import {configurePlannotatorUI} from '@plannotator/ui/configure';
import '@plannotator/ui/utils/math-eager';
import type {Annotation,HostDraft} from '@plannotator/ui/types';
import {EquationReader} from './EquationReader';
import {RelationshipGraph} from './RelationshipGraph';
import {api} from './api';
import {useReading} from './useReading';
import {ReplyImport} from './ReplyImport';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';
import {answerDetailLevels, formatQuestions, questionQuote} from './questions.js';

const currentId=decodeURIComponent(/^\/reader\/([^/]+)$/.exec(location.pathname)?.[1] || '');
configurePlannotatorUI({clickAWord:false,webmcp:{enabled:false},skillReferenceExport:false,
  imageSrcResolver:(src:string)=>/^(https?:|data:|blob:)/i.test(src)?src:`/api/reader/documents/${currentId}/asset?path=${encodeURIComponent(src)}`});
function normalizeNotes(snapshot:any):Annotation[] {
  return [...(snapshot?.annotations || []),...(snapshot?.codeAnnotations || []).map((a:any)=>({...a,
    type:'COMMENT',originalText:a.originalText || a.selectedText || '',text:a.text || a.comment || '',blockId:a.blockId || 'block-0'}))];
}
function usePanelWidth(panel: string, min: number, viewportFraction: number) {
  const key = `answerlens-${panel}-width`;
  const [width,setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return Number.isFinite(saved) && saved >= min ? saved : null;
  });
  useEffect(() => {
    if (width !== null) localStorage.setItem(key, String(width));
  }, [key, width]);
  const resize = (next: number) => setWidth(Math.round(Math.max(min, Math.min(window.innerWidth * viewportFraction, next))));
  return [width, resize] as const;
}

function PanelResize({panel,label,direction,resize}: {
  panel:string; label:string; direction:1 | -1; resize:(width:number)=>void;
}) {
  const dragStart = useRef<{x:number;width:number} | null>(null);
  return (
    <div className={`${panel}-resize panel-resize`} role="separator" aria-orientation="vertical" aria-label={label}
      tabIndex={0}
      onPointerDown={event=>{
        if (event.button !== 0 || !event.isPrimary) return;
        dragStart.current = {x:event.clientX,width:event.currentTarget.parentElement!.getBoundingClientRect().width};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event=>{
        const drag = dragStart.current;
        if (drag && event.currentTarget.hasPointerCapture(event.pointerId)) resize(drag.width + direction * (event.clientX - drag.x));
      }}
      onLostPointerCapture={()=>{dragStart.current=null;}}
      onKeyDown={event=>{
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        resize(event.currentTarget.parentElement!.getBoundingClientRect().width + direction * (event.key === 'ArrowRight' ? 20 : -20));
      }}/>
  );
}

function QuestionQuote({markdown}: {markdown: string}) {
  return markdown ? <blockquote className="note-quote">
    <RenderedMarkdown markdown={markdown} softLineBreaks/>
  </blockquote> : null;
}

type SavedReply = {childDocumentId?:string; id: string; questionId: string; title?: string; body: string; sourceId?: string};

const accentPalettes = [
  {id:'desert-gold',label:'沙漠金',dark:'#c8b185',light:'#806037'},
  {id:'mist-blue',label:'雾蓝',dark:'#91b4db',light:'#345d89'},
  {id:'sage-green',label:'鼠尾草绿',dark:'#99b895',light:'#3e644b'},
  {id:'dusk-purple',label:'暮紫',dark:'#b4a5cf',light:'#655185'},
  {id:'obsidian-purple',label:'Obsidian 紫',dark:'#a88bfa',light:'#7852c8'},
  {id:'rosewood',label:'玫瑰棕',dark:'#ca9fa8',light:'#854c5c'},
];

type ReadingColor = 'unread' | 'read';

function tintReadingColor(text: string, accent: string) {
  return '#' + [1, 3, 5].map(index => {
    const base = Number.parseInt(text.slice(index, index + 2), 16);
    const tint = Number.parseInt(accent.slice(index, index + 2), 16);
    return Math.round(base * 0.75 + tint * 0.25).toString(16).padStart(2, '0');
  }).join('');
}

function ReadingActionIcon({isRead}: {isRead: boolean}) {
  return isRead ? '✓' :
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 3v7h-7M20.7 10a9 9 0 1 0 0 4"/>
    </svg>;
}

function PanelActionIcon({action}: {action: 'close' | 'collapse' | 'expand' | 'switch'}) {
  const paths = {
    close: 'M4 4l8 8m0-8-8 8',
    collapse: 'M10 3L5 8l5 5',
    expand: 'M6 3l5 5-5 5',
    switch: 'M2 5h11l-2-2m3 8H3l2 2',
  };
  return <svg className={action === 'collapse' || action === 'expand' ? 'outline-direction-icon' : undefined}
    aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[action]}/></svg>;
}

function usePaneScroll(ref: React.RefObject<HTMLDivElement | null>, key: string | null) {
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!key || !pane) return;
    try {
      const top = Number(localStorage.getItem(key));
      if (Number.isFinite(top) && top >= 0 && localStorage.getItem(key) !== null) pane.scrollTop = top;
    } catch {}
    function save() {
      if (pane) {
        try { localStorage.setItem(key!, String(pane.scrollTop)); } catch {}
      }
    }
    pane.addEventListener('scroll', save, {passive:true});
    window.addEventListener('pagehide', save);
    return () => {
      pane.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
    };
  }, [ref, key]);
}

function useFitDisplayMath(root: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const shell = root.current;
    if (!shell) return;
    const displays = new Set<HTMLElement>();
    let frame = 0;
    let disposed = false;
    function fit() {
      frame = 0;
      for (const display of displays) {
        const available = display.clientWidth;
        const formula = display.querySelector<HTMLElement>('.katex');
        const html = formula?.querySelector<HTMLElement>('.katex-html');
        if (!available || !formula || !html) continue;
        formula.style.removeProperty('font-size');
        const normalSize = parseFloat(getComputedStyle(formula).fontSize);
        html.style.width = 'max-content';
        const natural = html.getBoundingClientRect().width;
        html.style.removeProperty('width');
        if (natural > available && normalSize > 0) {
          formula.style.fontSize = `${normalSize * Math.max(1, available - 1) / natural}px`;
        }
      }
    }
    function schedule() {
      if (!disposed && !frame) frame = requestAnimationFrame(fit);
    }
    const resize = new ResizeObserver(schedule);
    function collect() {
      const next = new Set(shell!.querySelectorAll<HTMLElement>(
        '.answer-document .katex-display, .linked-reply-body .katex-display, .note-quote .katex-display'));
      for (const display of displays) {
        if (!next.has(display)) {
          resize.unobserve(display);
          displays.delete(display);
        }
      }
      for (const display of next) {
        if (!displays.has(display)) {
          displays.add(display);
          resize.observe(display);
        }
      }
      if (displays.size) schedule();
    }
    const changes = new MutationObserver(collect);
    changes.observe(shell, {childList:true, subtree:true});
    window.addEventListener('resize', schedule);
    void document.fonts?.ready.then(schedule);
    collect();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      changes.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [root]);
}

export function App() {
  const shell = useRef<HTMLDivElement>(null);
  useFitDisplayMath(shell);
  const [doc,setDoc]=useState<any>(null),[documents,setDocuments]=useState<LibraryDocument[]>([]),[error,setError]=useState('');
  const [notesWidth,resizeNotes] = usePanelWidth('notes', 280, 0.5);
  const [outlineWidth,resizeOutline] = usePanelWidth('outline', 150, 0.25);
  const [themePreference,setThemePreference] = useState<'light' | 'dark' | 'system'>(() => {
    const saved = localStorage.getItem('answerlens-theme');
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  });
  const [systemDark,setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = themePreference === 'system' ? (systemDark ? 'dark' : 'light') : themePreference;
  useEffect(() => {
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(scheme.matches);
    update();
    scheme.addEventListener('change', update);
    return () => scheme.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    localStorage.setItem('answerlens-theme', themePreference);
  }, [theme, themePreference]);
  const [accentId,setAccentId] = useState(() => localStorage.getItem('answerlens-accent'));
  const accent = accentPalettes.find(palette=>palette.id===accentId) ?? accentPalettes[0];
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    localStorage.setItem('answerlens-accent', accent.id);
    if (accent === accentPalettes[0]) return;
    style.setProperty('--al-accent', accent[theme]);
    style.setProperty('--al-selected', `color-mix(in srgb, var(--al-accent) ${theme==='dark'?14:10}%, transparent)`);
    return () => {
      style.removeProperty('--al-accent');
      style.removeProperty('--al-selected');
    };
  }, [accent, theme]);
  const [language,setLanguage] = useState<Language>(() => localStorage.getItem('answerlens-language') === 'en' ? 'en' : 'zh-CN');
  const [replyLanguage,setReplyLanguage] = useState<Language>(() =>
    localStorage.getItem('answerlens-prompt-language') === 'en' ? 'en' : 'zh-CN');
  const t: Translate = text => translate(language, text);
  function updateReplyLanguage(value: string) {
    const selected = value === 'en' ? 'en' : 'zh-CN';
    localStorage.setItem('answerlens-prompt-language', selected);
    setReplyLanguage(selected);
  }
  const settings = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem('answerlens-language', language);
  }, [language]);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const panel = settings.current;
      if (panel?.open && event.target instanceof Node && !panel.contains(event.target)) panel.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      const panel = settings.current;
      if (event.key !== 'Escape' || !panel?.open) return;
      panel.open = false;
      panel.querySelector('summary')?.focus();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  const [colors,setColors] = useState({unread:'#c8b185', read:'#d5d9e0'});
  const defaultUnread = theme === 'light' ? '#806037' : '#c8b185';
  const defaultRead = theme === 'light' ? '#29313d' : '#d5d9e0';
  const [followTheme, setFollowTheme] = useState(() => ({
    unread: localStorage.getItem('answerlens-unread-follows-theme') === '1',
    read: localStorage.getItem('answerlens-read-follows-theme') === '1',
  }));
  function updateFollowTheme(kind: ReadingColor, enabled: boolean) {
    localStorage.setItem(`answerlens-${kind}-follows-theme`, enabled ? '1' : '0');
    setFollowTheme(current=>({...current,[kind]:enabled}));
  }
  const effectiveUnread = followTheme.unread ? accent[theme] : colors.unread;
  const effectiveRead = followTheme.read ? tintReadingColor(defaultRead, accent[theme]) : colors.read;
  function updateColor(kind: ReadingColor, value: string) {
    localStorage.setItem(`answerlens-${kind}-color-${theme}`, value);
    setColors(current=>({...current,[kind]:value}));
  }
  function resetColors() {
    localStorage.removeItem(`answerlens-unread-color-${theme}`);
    localStorage.removeItem(`answerlens-read-color-${theme}`);
    setColors({unread:defaultUnread,read:defaultRead});
  }
  useLayoutEffect(() => {
    const load = (kind: string, fallback: string) => {
      const saved = localStorage.getItem(`answerlens-${kind}-color-${theme}`);
      return saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved : fallback;
    };
    setColors({unread:load('unread',defaultUnread),read:load('read',defaultRead)});
  }, [theme, defaultUnread, defaultRead]);
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    style.setProperty('--al-unread', effectiveUnread);
    style.setProperty('--al-read', effectiveRead);
    return () => {
      style.removeProperty('--al-unread');
      style.removeProperty('--al-read');
    };
  }, [effectiveUnread, effectiveRead]);
  const [importReplies, setImportReplies] = useState(false);
  const [hostDraft,setHostDraft]=useState<HostDraft|null>(null),[composer,setComposer]=useState<any>(null),[text,setText]=useState('');
  const [selectedNote,setSelectedNote]=useState<string|null>(null),[saving,setSaving]=useState(false),[saveMessage,setSaveMessage]=useState('');
  const [copyMessage,setCopyMessage]=useState(''),[copyText,setCopyText]=useState(''),[library,setLibrary]=useState(!currentId);
  const [failed,setFailed]=useState<any>(null);
  const container=useRef<HTMLDivElement>(null),viewer=useRef<ViewerHandle>(null),docRef=useRef<any>(null),busyRef=useRef(false);
  const pointerStart=useRef<{x:number;y:number}|null>(null);
  docRef.current=doc;busyRef.current=saving;
  const [outline,setOutline]=useState(true);
  const outlineControl = useRef<HTMLButtonElement>(null);
  const focusOutlineControl = useRef(false);
  useLayoutEffect(() => {
    if (focusOutlineControl.current) {
      focusOutlineControl.current = false;
      outlineControl.current?.focus({preventScroll:true});
    }
  }, [outline]);
  function toggleOutlineFromLeft(event: React.MouseEvent) {
    focusOutlineControl.current = event.detail === 0;
    setOutline(!outline);
  }
  const notes=useMemo(()=>normalizeNotes(doc?.annotations),[doc?.annotations]);
  const replyViewKey = `answerlens-reply-view:${encodeURIComponent(currentId)}`;
  const [replyId,setReplyId] = useState(() => localStorage.getItem(replyViewKey));
  const [folders,setFolders] = useState<LibraryFolder[]>([]);
  const [titleDraft,setTitleDraft] = useState<string | null>(null);
  const [renamingTitle,setRenamingTitle] = useState(false);
  const [renameTitleError,setRenameTitleError] = useState('');
  const titleEditButton = useRef<HTMLButtonElement>(null);
  function closeTitleEditor(restoreFocus = true) {
    setTitleDraft(null);
    setRenameTitleError('');
    if (restoreFocus) requestAnimationFrame(()=>titleEditButton.current?.focus());
  }
  async function saveDocumentTitle(event: React.FormEvent) {
    event.preventDefault();
    const title = titleDraft?.trim();
    if (!title || !doc || renamingTitle) return;
    if (title === doc.title) { closeTitleEditor(); return; }
    setRenamingTitle(true);
    setRenameTitleError('');
    try {
      updateLibrary(await api('/documents/'+encodeURIComponent(doc.id)+'/library',{op:'rename',title}));
      setDoc(old=>old?.id===doc.id ? {...old,title} : old);
      closeTitleEditor();
    } catch (error) {
      setRenameTitleError((error as Error).message);
    } finally {
      setRenamingTitle(false);
    }
  }
  const [nextDraft,setNextDraft] = useState<{markdown:string;title?:string}|null>(null);
  const [nextSaving,setNextSaving] = useState(false);
  const [nextError,setNextError] = useState('');
  async function addNextChapter(event:React.FormEvent, title:string) {
    event.preventDefault();
    if (!doc || !nextDraft?.markdown.trim() || nextSaving) return;
    setNextSaving(true);
    setNextError('');
    try {
      const result = await api('/register',{kind:'text',input:nextDraft.markdown,title,previousDocumentId:doc.id});
      location.assign('/reader/'+encodeURIComponent(result.id));
    } catch (error) {
      setNextError((error as Error).message);
      setNextSaving(false);
    }
  }
  function updateLibrary(data: LibraryData) {
    setDocuments(data.documents);
    setFolders(data.folders ?? []);
    setDoc((old:any)=>old ? {...old,
      title:data.documents.find(item=>item.id===old.id)?.title ?? old.title,
      sequence:data.documents.some(item=>item.id===old.id) ? (() => {
        const item = data.documents.find(item=>item.id===old.id)!;
        return {previous:data.documents.find(candidate=>candidate.id===item.previousId),
          next:data.documents.find(candidate=>candidate.id===item.nextId)};
      })() : old.sequence,
      ancestors:old.ancestors?.map(ancestor=>({...ancestor,
        title:data.documents.find(item=>item.id===ancestor.id)?.title ?? ancestor.title})),
    } : old);
  }
  useEffect(()=>{
    if (doc?.title) document.title=doc.title+' · AnswerLens';
  },[doc?.title]);
  const replies: SavedReply[] = doc?.replies || [];
  const activeReply = replyId === null
    ? replies.find(reply => localStorage.getItem(
      `answerlens-reply-open:${encodeURIComponent(currentId)}:${encodeURIComponent(reply.id)}`) === '1')
    : replies.find(reply => reply.id === replyId);
  const notesList = useRef<HTMLDivElement>(null);
  const closeReplyControl = useRef<HTMLButtonElement>(null);
  const replyReturn = useRef<{control: HTMLButtonElement; top: number} | null>(null);
  function jumpToQuestion(note: Annotation) {
    const article = container.current?.querySelector('article[data-doc-text-root]');
    if (!article) return;
    const id = CSS.escape(note.id);
    const highlight = article.querySelector(`[data-bind-id="${id}"], [data-highlight-id="${id}"]`);
    const target = highlight || (note.blockId && article.querySelector(`[data-block-id="${CSS.escape(note.blockId)}"]`));
    if (target) target.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    });
  }
  function setReplyView(id: string) {
    localStorage.setItem(replyViewKey, id);
    setReplyId(id);
  }
  const [sectionJump, setSectionJump] = useState<{
    id: string; parent?: {id: string; title: string; markdown: string; documentHash: string}; restoreScroll?: boolean;
  } | null>(null);
  const previewRequest = useRef(0);
  const [previewError, setPreviewError] = useState('');
  const [sectionDrop, setSectionDrop] = useState(false);
  const draggedItem = useRef<{type: string; id: string} | null>(null);
  const sectionScroll = useRef<HTMLDivElement>(null);
  const sectionEnd = useRef<HTMLDivElement>(null);
  const sectionDragType = 'application/x-answerlens-heading';
  const parentDragType = 'application/x-answerlens-parent';
  const [pdfPreview,setPdfPreview] = useState<OpenPdf | null>(null);
  const pdfRequest = useRef(0);
  const pdfWrites = useRef<Promise<unknown>>(Promise.resolve());
  const pdfPositionKey = `answerlens-pdf-position:${encodeURIComponent(currentId)}`;
  function writePdf(work:(store:IDBObjectStore)=>IDBRequest) {
    const write = pdfWrites.current.catch(()=>{}).then(()=>pdfStorage('readwrite',work));
    pdfWrites.current = write;
    return write;
  }
  function closePdf() {
    ++pdfRequest.current;
    setPdfPreview(null);
    void writePdf(store=>store.delete(currentId)).catch(()=>setPreviewError('无法保存 PDF 阅读窗'));
  }
  async function showPdf(file:PdfFile, request:number, persist:boolean) {
    try {
      const opened = await openPdf(file);
      if (request !== pdfRequest.current) {
        await opened.destroy();
        return;
      }
      setPdfPreview(opened);
      if (persist) {
        try {await writePdf(store=>store.put(file,currentId));}
        catch {if (request === pdfRequest.current) setPreviewError('无法保存 PDF 阅读窗');}
      }
    } catch {
      if (request === pdfRequest.current) setPreviewError('无法打开 PDF');
    }
  }
  useEffect(()=>{
    if (!currentId || !globalThis.indexedDB) return;
    const request = ++pdfRequest.current;
    void pdfStorage('readonly',store=>store.get(currentId)).then(file=>{
      if (file && request === pdfRequest.current) void showPdf(file,request,false);
    }).catch(()=>{});
    return ()=>{++pdfRequest.current;};
  },[]);
  useEffect(()=>()=>{if (pdfPreview) void pdfPreview.destroy();},[pdfPreview]);
  useEffect(()=>{
    if (!currentId) return;
    function preventFileNavigation(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    }
    window.addEventListener('drop',preventFileNavigation);
    window.addEventListener('dragover',preventFileNavigation);
    return ()=>{
      window.removeEventListener('drop',preventFileNavigation);
      window.removeEventListener('dragover',preventFileNavigation);
    };
  },[]);
  function startPreviewDrag(event: React.DragEvent, type: string, id: string) {
    draggedItem.current = {type,id};
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(type,id);
  }
  function endPreviewDrag() {
    draggedItem.current = null;
    setSectionDrop(false);
  }
  const replyScroll = useRef<HTMLDivElement>(null);
  const paneKey = `answerlens-pane:${encodeURIComponent(currentId)}`;
  const sectionViewKey = `${paneKey}:section`;
  const sectionScrollKey = `${paneKey}:section-scroll`;
  async function openParentPreview(id: string, savedHash?: string) {
    const request = ++previewRequest.current;
    setPreviewError('');
    let parent;
    try {
      parent = await api('/documents/' + encodeURIComponent(id));
    } catch {
      if (request === previewRequest.current) setPreviewError('无法打开父文档');
      return;
    }
    if (request !== previewRequest.current) return;
    const restoreScroll = savedHash === parent.documentHash;
    try {
      if (!restoreScroll) localStorage.removeItem(sectionScrollKey);
      localStorage.setItem(sectionViewKey, JSON.stringify({parentId:id, hash:parent.documentHash}));
    } catch {}
    setSectionJump({id, parent, restoreScroll});
  }
  function setSectionView(id: string | null) {
    ++previewRequest.current;
    setPreviewError('');
    try {
      localStorage.removeItem(sectionScrollKey);
      if (id) localStorage.setItem(sectionViewKey, JSON.stringify({id, hash:doc?.documentHash}));
      else localStorage.removeItem(sectionViewKey);
    } catch {}
    setSectionJump(id ? {id} : null);
  }
  useLayoutEffect(() => {
    ++previewRequest.current;
    endPreviewDrag();
    setSectionJump(null);
    if (!doc?.documentHash) return;
    try {
      const saved = JSON.parse(localStorage.getItem(sectionViewKey) ?? 'null');
      if (saved?.parentId) {
        if (doc.ancestors?.some((ancestor: {id:string})=>ancestor.id === saved.parentId)) {
          void openParentPreview(saved.parentId, saved.hash);
        } else {
          localStorage.removeItem(sectionViewKey);
          localStorage.removeItem(sectionScrollKey);
        }
      } else if (saved?.hash === doc.documentHash &&
          parseMarkdownToBlocks(doc.markdown).some(block=>block.type === 'heading' && block.id === saved.id)) {
        setSectionJump({id:saved.id});
      }
    } catch {}
  }, [doc?.id, doc?.markdown, doc?.documentHash, sectionViewKey]);
  useLayoutEffect(() => {
    const scroll = sectionScroll.current;
    const end = sectionEnd.current;
    if (!sectionJump || !scroll || !end) return;
    end.style.height = '0px';
    if (sectionJump.parent) {
      if (!sectionJump.restoreScroll) scroll.scrollTop = 0;
      return;
    }
    const heading = scroll.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(sectionJump.id)}"]`);
    if (!heading) return;
    const top = Math.max(0, heading.getBoundingClientRect().top - scroll.getBoundingClientRect().top
      + scroll.scrollTop - scroll.clientTop);
    end.style.height = `${Math.max(0, Math.ceil(top + scroll.clientHeight - scroll.scrollHeight))}px`;
    scroll.scrollTop = top;
  }, [sectionJump]);
  usePaneScroll(sectionScroll, sectionJump && !pdfPreview ? sectionScrollKey : null);
  usePaneScroll(replyScroll, doc && activeReply && !sectionJump && !pdfPreview ? `${paneKey}:reply:${activeReply.id}` : null);
  usePaneScroll(notesList, doc && !activeReply && !sectionJump && !pdfPreview ? `${paneKey}:notes` : null);
  function openReply(reply: SavedReply, control?: HTMLButtonElement) {
    if (pdfPreview) closePdf();
    else ++pdfRequest.current;
    setSectionView(null);
    if (activeReply?.id === reply.id) return;
    const returnControl = control ?? notesList.current?.querySelector<HTMLButtonElement>(
      `[data-reply-id="${CSS.escape(reply.id)}"]`);
    if (returnControl) {
      replyReturn.current = {
        control: returnControl,
        top: replyReturn.current?.top ?? notesList.current?.scrollTop ?? 0,
      };
    }
    setReplyView(reply.id);
  }
  function selectQuestionFromBody(id: string | null) {
    setSelectedNote(id);
    if (!id) return;
    const reply = replies.findLast(item => item.questionId === id);
    if (reply) openReply(reply);
  }
  useLayoutEffect(() => {
    const previous = replyReturn.current;
    if (!previous) return;
    if (activeReply) {
      closeReplyControl.current?.focus({preventScroll:true});
    } else {
      if (notesList.current) notesList.current.scrollTop = previous.top;
      previous.control.focus({preventScroll:true});
      replyReturn.current = null;
    }
  }, [activeReply?.id]);
  const [checkedQuestions, setCheckedQuestions] = useState<Set<string>>(() => new Set());
  const copyableQuestions = notes.filter(note => note.type !== 'DELETION' && note.text?.trim());
  const copiedHighlightSelectors = notes
    .filter(note => (note as Annotation & {copiedToChatGPT?: boolean}).copiedToChatGPT)
    .map(note => `.answer-document .annotation-highlight.comment[data-bind-id="${CSS.escape(note.id)}"]`)
    .join(', ');
  const resolvedMathSelectors = notes
    .filter(note => (note as Annotation & {resolved?: boolean}).resolved)
    .map(note => `.answer-document .math-block-annotation.comment[data-bind-id="${CSS.escape(note.id)}"]`)
    .join(', ');
  const checkedNotes = copyableQuestions.filter(note => checkedQuestions.has(note.id));
  function chooseQuestions(ids: string[]) {
    setCheckedQuestions(new Set(ids));
    if (!ids.length) setChoosingDetail(false);
    setCopyText('');
    setCopyMessage('');
  }
  const blocks=useMemo(()=>parseMarkdownToBlocks(doc?.markdown || ''),[doc?.markdown]);
  const sections = useMemo(() => blocks.flatMap((heading, start) => {
    if (heading.type !== 'heading') return [];
    const level = heading.level || 1;
    const end = blocks.findIndex((block, index) =>
      index > start && block.type === 'heading' && (block.level || 1) <= level);
    return [{heading, endLine: end < 0 ? undefined : blocks[end].startLine - 1, blockIds: blocks.slice(start, end < 0 ? blocks.length : end).map(block => block.id)}];
  }), [blocks]);
  const reading=useReading(doc,container,progress=>setDoc((old:any)=>old?{...old,progress}:old));
  const sectionProgress = useMemo(() => new Map(sections.map(({heading, blockIds}) => {
    let read = 0;
    let total = 0;
    for (const id of blockIds) {
      const progress = reading.blockProgress?.get(id);
      if (!progress) continue;
      read += progress.read;
      total += progress.total;
    }
    return [heading.id, {read, total}];
  })), [sections, reading.blockProgress]);
  useLayoutEffect(() => {
    if (!doc?.id || !doc.documentHash) return;
    const key = `answerlens-position:${doc.id}`;
    const documentHash = doc.documentHash;
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';

    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved?.documentHash === documentHash && Number.isFinite(saved.top) && saved.top >= 0) {
        window.scrollTo({top: saved.top, behavior: 'instant'});
      }
    } catch {
      // Reading still works if storage is unavailable.
    }

    let frame = 0;
    function save() {
      try {
        localStorage.setItem(key, JSON.stringify({documentHash, top: window.scrollY}));
      } catch {
        // Reading still works if storage is unavailable.
      }
    }
    function onScroll() {
      if (frame) return;
      frame = requestAnimationFrame(() => {frame = 0; save();});
    }
    window.addEventListener('scroll', onScroll, {passive: true});
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', save);
      cancelAnimationFrame(frame);
      history.scrollRestoration = previousRestoration;
    };
  }, [doc?.id, doc?.documentHash]);
  const [headingTargets, setHeadingTargets] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    setHeadingTargets(Array.from(container.current?.querySelectorAll<HTMLElement>('[data-block-type="heading"][data-block-id]') ?? []));
  }, [blocks]);
  const [currentHeading, setCurrentHeading] = useState<string | undefined>();
  const outlineScroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const main = container.current;
    if (!main || !headingTargets.length || !main.contains(headingTargets[0])) {
      setCurrentHeading(undefined);
      return;
    }
    let frame = 0;
    function update() {
      frame = 0;
      let active: HTMLElement | undefined;
      const line = (parseFloat(getComputedStyle(headingTargets[0]).scrollMarginTop) || 0) + 1;
      for (const heading of headingTargets) {
        if (heading.getBoundingClientRect().top > line) break;
        active = heading;
      }
      const last = headingTargets[headingTargets.length - 1];
      const lastTop = last.getBoundingClientRect().top;
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1 &&
          lastTop >= 0 && lastTop < window.innerHeight) {
        active = last;
      }
      setCurrentHeading(active?.dataset.blockId);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(main.querySelector('[data-doc-text-root]') ?? main);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [headingTargets, doc?.id, doc?.documentHash]);
  useLayoutEffect(() => {
    const list = outlineScroll.current;
    const item = list?.querySelector('[aria-current="location"]');
    if (!outline || library || !list || !item) return;
    const bounds = list.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [currentHeading, outline, library]);
  function markSection(headingId: string, isRead: boolean) {
    const section = sections.find(({heading}) => heading.id === headingId);
    if (section) reading.markBlocks(section.blockIds, isRead);
  }
  const [composerAnchor, setComposerAnchor] = useState<{x:number;top:number;bottom:number} | null>(null);
  const composerPopup = useRef<HTMLDivElement>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const selectNewQuestion = useRef(false);
  function prefillQuestion() {
    selectNewQuestion.current = true;
    setText(t('能把这里解释得更清楚一些吗？'));
  }
  useLayoutEffect(() => {
    if (!composer || !composerInput.current) return;
    composerInput.current.focus({preventScroll:true});
    if (selectNewQuestion.current) composerInput.current.select();
    selectNewQuestion.current = false;
  }, [composer]);
  const selectionToolbar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const toolbar = composerPopup.current ?? selectionToolbar.current;
    const anchor = composerAnchor ?? reading.selected?.anchor;
    if (!toolbar || !anchor) return;
    function place() {
      if (!toolbar) return;
      const margin = 12;
      const gap = 8;
      const {width, height} = toolbar.getBoundingClientRect();
      const selectionTop = anchor.top - window.scrollY;
      const selectionBottom = anchor.bottom - window.scrollY;
      toolbar.style.visibility = !composerAnchor && (selectionBottom < 68 || selectionTop > window.innerHeight) ? 'hidden' : 'visible';
      const left = anchor.x - window.scrollX - width / 2;
      const above = selectionTop - height - gap;
      const below = selectionBottom + gap;
      const top = composerAnchor && below + height + margin <= window.innerHeight
        ? below : above >= 68 + margin ? above : below;
      toolbar.style.left = Math.max(margin, Math.min(left, window.innerWidth - width - margin)) + 'px';
      toolbar.style.top = Math.max(68 + margin, Math.min(top, window.innerHeight - height - margin)) + 'px';
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(toolbar);
    window.addEventListener('scroll', place, {passive:true});
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [reading.selected, composerAnchor]);
  useEffect(()=>{
    let closed=false;api('/documents').then(value=>{if(!closed)updateLibrary(value);}).catch(e=>setError(e.message));
    if(currentId)api('/documents/'+currentId).then(value=>{if(!closed){setDoc(value);document.title=value.title+' · AnswerLens';void api('/documents/'+currentId+'/opened',{}).catch(()=>{});}}).catch(e=>setError(e.message));
    return()=>{closed=true;};
  },[]);
  useEffect(()=>{
    if(!doc)return;
    const timer=setTimeout(()=>viewer.current?.applySharedAnnotations(notes),100);return()=>clearTimeout(timer);
  },[doc?.id,notes]);
  useEffect(()=>{
    if(!currentId)return;
    const interval=setInterval(async()=>{
      if(document.hidden || busyRef.current || failed)return;
      try {
        const latest=await api('/documents/'+currentId);
        if(latest.documentHash!==docRef.current?.documentHash){setError('正文已修改，请重新打开文档以继续阅读。');return;}
        setDoc((old:any)=>old?{...old,title:latest.title,ancestors:latest.ancestors,sequence:latest.sequence,annotations:JSON.stringify(old.annotations)===JSON.stringify(latest.annotations)?old.annotations:latest.annotations,progress:latest.progress,replies:JSON.stringify(old.replies)===JSON.stringify(latest.replies)?old.replies:latest.replies}:old);
      }catch(e:any){setSaveMessage('连接中断 · '+e.message);}
    },5000);return()=>clearInterval(interval);
  },[failed]);
  async function mutate(operation:any,onSuccess?:()=>void) {
    if(!doc || saving)return;
    if(operation.op==='delete'){
      const count=(doc.replies ?? []).filter(r=>r.questionId===operation.id).reduce((n,r)=>n+1+(r.descendantCount ?? 0),0);
      if(count && !window.confirm(t("同时删除关联回复")+" ("+count+")?"))return;
      operation={...operation,deleteReplyCount:count};
    }
    setSaving(true);setSaveMessage('正在保存批注…');
    try {
      const result=await api(`/documents/${doc.id}/annotations`,{...operation,documentHash:doc.documentHash});
      setDoc((old:any)=>({...old,annotations:result.snapshot,replies:operation.op==='delete'?old.replies?.filter(r=>r.questionId!==operation.id):old.replies}));setSaveMessage('批注已保存到 OneDrive');setFailed(null);onSuccess?.();
    }catch(e:any){setSaveMessage('未保存 · '+e.message);setFailed({operation,onSuccess});}
    finally{setSaving(false);}
  }
  function anchorForQuestion(annotation: Pick<Annotation, 'blockId'>) {
    if (reading.selected?.anchor) return reading.selected.anchor;
    const rect = container.current?.querySelector(
      `[data-block-id="${CSS.escape(annotation.blockId)}"]`)?.getBoundingClientRect();
    return anchorFromRect(rect);
  }
  function anchorFromRect(rect?: DOMRect) {
    return {
      x: (rect ? (rect.left + rect.right) / 2 : window.innerWidth / 2) + window.scrollX,
      top: (rect?.top ?? 80) + window.scrollY,
      bottom: (rect?.bottom ?? 80) + window.scrollY,
    };
  }
  function dismissComposer() {
    if (composerAnchor) {
      hostDraft?.cancel();
      reading.clearSelection();
      setFailed((previous:any)=>previous?.operation.annotation?.id === composer?.id ? null : previous);
    }
    setComposerAnchor(null);
    setComposer(null);
    setText('');
  }
  function startComment(global=false) {
    const annotation=global?{id:crypto.randomUUID(),type:'GLOBAL_COMMENT',blockId:'',originalText:'',startOffset:0,endOffset:0,createdA:Date.now()}
      :hostDraft?.annotation || (reading.selected?{id:crypto.randomUUID(),type:'COMMENT',blockId:reading.selected.changes[0].blockId,
        originalText:reading.selected.text,startOffset:reading.selected.changes[0].start,endOffset:reading.selected.changes[0].end,createdA:Date.now()}:null);
    if(annotation){
      setSaveMessage('');
      setComposerAnchor(global ? null : anchorForQuestion(annotation));
      const quoteBlockIds = global ? undefined : reading.selected?.changes.map((change:any)=>change.blockId);
      setComposer(quoteBlockIds?.length ? {...annotation, quoteBlockIds} : annotation);
      prefillQuestion();
    }
  }
  function startSectionComment(section: typeof sections[number], target: HTMLElement) {
    if (composer) {
      composerInput.current?.focus({preventScroll:true});
      return;
    }
    if (!doc || saving) return;
    const headingText = Array.from(target.childNodes)
      .filter(node=>!(node instanceof Element && node.matches('.heading-actions')))
      .map(node=>node.textContent ?? '').join('').trim();
    const sectionQuote = doc.markdown.split('\n')
      .slice(section.heading.startLine - 1, section.endLine).join('\n').trimEnd();
    setSaveMessage('');
    setComposerAnchor(anchorFromRect(target.getBoundingClientRect()));
    setComposer({
      id:crypto.randomUUID(), type:'COMMENT', blockId:section.heading.id,
      originalText:headingText || section.heading.content, startOffset:0,
      endOffset:(headingText || section.heading.content).length, createdA:Date.now(), sectionQuote,
    });
    prefillQuestion();
  }
  function saveComment() {
    if(!text.trim() || !composer)return;
    mutate({op:'upsert',annotation:{...composer,text:text.trim(),copiedToChatGPT:composer.text === text.trim() && composer.copiedToChatGPT === true}},()=>{if (!composerAnchor) setSelectedNote(composer.id);dismissComposer();});
  }
  const [choosingDetail,setChoosingDetail] = useState(false);
  const copyControl = useRef<HTMLButtonElement>(null);
  const standardDetail = useRef<HTMLButtonElement>(null);
  const restoreCopyFocus = useRef(false);
  const showDetailPicker = choosingDetail && checkedNotes.length > 0;
  useLayoutEffect(() => {
    if (showDetailPicker) standardDetail.current?.focus({preventScroll:true});
    else if (restoreCopyFocus.current && !saving && checkedNotes.length) {
      restoreCopyFocus.current = false;
      copyControl.current?.focus({preventScroll:true});
    }
  }, [showDetailPicker, saving, checkedNotes.length]);
  function closeDetailPicker() {
    restoreCopyFocus.current = true;
    setChoosingDetail(false);
  }
  async function copyQuestions(detail: number) {
    closeDetailPicker();
    setCopyMessage('正在整理疑问…');setCopyText('');
    const result=formatQuestions({annotations:checkedNotes}, doc?.markdown, blocks, doc?.id, detail, replyLanguage, language);
    if(result.count) result.text=[doc.title,...(doc.ancestors ?? []).map(a=>a.question).filter(Boolean),result.text].join("\n\n");
    if(!result.count){setCopyMessage('先添加并保存疑问，再复制到 ChatGPT。');return;}
    try {
      await navigator.clipboard.writeText(result.text);
    } catch {
      setCopyText(result.text);
      setCopyMessage('请选中下面的文本，按 ⌘C 复制。');
      return;
    }
    setCopyMessage(`已复制 ${result.count} 条疑问，切回原 ChatGPT 会话粘贴即可。`);
    await mutate({op:'mark-copied',ids:checkedNotes.map(note=>note.id)});
  }
  const onDraft = (draft: HostDraft | null) => {
    setHostDraft(draft);
    if (draft?.intent === 'compose') {
      setSaveMessage('');
      setComposerAnchor(draft.annotation.type === 'GLOBAL_COMMENT' ? null : anchorForQuestion(draft.annotation));
      setComposer(draft.annotation);
      prefillQuestion();
    }
  };
  function quoteFor(annotation:any) {
    const {original, formulas} = questionQuote(annotation, doc?.markdown, blocks);
    return [original, ...formulas].filter(Boolean).join('\n\n');
  }
  const questionComposer = composer && <div ref={composerAnchor ? composerPopup : undefined} className={composerAnchor ? "composer selection-composer" : "composer"}><label>{t(composer.sectionQuote ? '针对本节' : composer.originalText ? '针对选中文字' : '针对整段回答')}</label>
            <QuestionQuote markdown={quoteFor(composer)}/>
            <textarea ref={composerInput} aria-label={t("输入阅读疑问")} placeholder={t("哪里不理解？")} value={text} onChange={e=>setText(e.target.value)}
              onKeyDown={event=>{
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                if (!saving && !event.repeat) saveComment();
              }}/>
            {composerAnchor && saveMessage.startsWith("未保存") && <p role="alert">{t(saveMessage)}</p>}
            <div className="line"><button disabled={saving} onClick={dismissComposer}>{t("取消")}</button><button className="primary" onClick={saveComment} disabled={saving||!text.trim()}>{t(saving?'保存中…':'保存疑问')}</button></div></div>;
  const nextTitle = nextDraft?.title ?? /^#{1,6}\s+(.+)$/m.exec(nextDraft?.markdown ?? '')?.[1]
    ?.replace(/^\*\*|\*\*$/g,'').slice(0,200) ?? '';
  return <div className="answerlens-shell" ref={shell}>
    {copiedHighlightSelectors && <style>{`${copiedHighlightSelectors} {
      background: transparent !important;
      box-shadow: none;
      border-bottom-color: color-mix(in srgb, var(--al-accent) 60%, transparent);
    }`}</style>}
    {resolvedMathSelectors && <style>{`${resolvedMathSelectors} {
      --al-math-note-fill: transparent;
      --al-math-note-color: var(--al-muted);
    }`}</style>}
    <header className="app-header">
      <div className="header-start">
        <a className="brand" href="/" aria-label="AnswerLens">
          <span className="brand-mark" aria-hidden="true">
            <svg className="brand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 20H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M8 7h6M8 11h2"/>
              <circle cx="15.5" cy="14.5" r="4"/>
              <path d="m18.3 17.3 2.7 2.7"/>
            </svg>
          </span>
          <span className="brand-name">AnswerLens</span>
        </a>

      </div>
      {doc?.title && <nav className="document-name" aria-label={t("阅读路径")}>
        {doc.ancestors?.map(a=><React.Fragment key={a.id}>
          <a href={'/reader/'+encodeURIComponent(a.id)} title={a.title} draggable
            onDragStart={event=>startPreviewDrag(event,parentDragType,a.id)} onDragEnd={endPreviewDrag}>{a.title}</a>
          <span className="breadcrumb-separator" aria-hidden="true">›</span>
        </React.Fragment>)}
        {titleDraft === null ? <button ref={titleEditButton} type="button" className="document-title-edit"
          aria-current="page" aria-label={t("重命名")+" · "+doc.title} title={t("重命名")+" · "+doc.title}
          onClick={()=>setTitleDraft(doc.title)}>
          <span>{doc.title}</span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>
          </svg>
        </button> : <form className="document-title-form" onSubmit={saveDocumentTitle}>
          <input autoFocus aria-label={t("文档标题")} value={titleDraft} maxLength={200} readOnly={renamingTitle}
            onFocus={event=>event.currentTarget.select()} onChange={event=>setTitleDraft(event.currentTarget.value)}
            onBlur={()=>{if(!renamingTitle) closeTitleEditor(false);}}
            onKeyDown={event=>{if(event.key==='Escape' && !renamingTitle){event.preventDefault();closeTitleEditor();}}}/>
        </form>}
      </nav>}
      {renameTitleError && <div className="document-title-error" role="alert">{t(renameTitleError)}</div>}
      <div className="header-actions">
      <details className="settings" ref={settings}>
        <summary aria-label={t("设置")} title={t("设置")}><span aria-hidden="true">⚙︎</span></summary>
        <div className="settings-panel">
          <label className="settings-language">{t("语言")}
            <select value={language} onChange={event=>setLanguage(event.currentTarget.value === 'en' ? 'en' : 'zh-CN')}>
              <option value="zh-CN" lang="zh-CN">中文</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
          <label className="settings-reply-language">{t("回复语言")}
            <select value={replyLanguage} aria-describedby="reply-language-help" onChange={event=>updateReplyLanguage(event.currentTarget.value)}>
              <option value="zh-CN" lang="zh-CN">中文</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
          <p className="settings-help" id="reply-language-help">{t("复制的提示词使用界面语言，ChatGPT 按这里选择的语言回答。")}</p>
          <label className="settings-theme">{t("外观")}
            <select value={themePreference} onChange={event=>{
              const value = event.currentTarget.value;
              setThemePreference(value === 'light' || value === 'dark' ? value : 'system');
            }}>
              <option value="system">{t("跟随系统")}</option>
              <option value="light">{t("浅色")}</option>
              <option value="dark">{t("深色")}</option>
            </select>
          </label>
          <h2 id="accent-title">{t("主题色")}</h2>
          <div className="accent-palettes" role="group" aria-labelledby="accent-title">
            {accentPalettes.map(palette=><button type="button" key={palette.id}
              aria-pressed={palette===accent} onClick={()=>setAccentId(palette.id)}>
              <span aria-hidden="true" style={{backgroundColor:palette[theme]}}/>{t(palette.label)}
            </button>)}
          </div>
          <h2>{t("配色")}</h2>
          <div className="reading-palette">
            {(['unread','read'] as const).map(kind=>{
              const label = t(kind === 'unread' ? '未读色' : '已读色');
              return <div key={kind} className="reading-color-option">
                <label>{label} <input type="color" disabled={followTheme[kind]}
                  value={kind === 'unread' ? effectiveUnread : effectiveRead}
                  onChange={event=>updateColor(kind,event.currentTarget.value)}/></label>
                <label className="reading-color-follow">
                  <input type="checkbox" checked={followTheme[kind]}
                    aria-label={label + ' · ' + t('跟随主题')}
                    onChange={event=>updateFollowTheme(kind,event.currentTarget.checked)}/>
                  {t('跟随主题')}
                </label>
              </div>;
            })}
            <button type="button" onClick={resetColors}>
              {t(followTheme.unread || followTheme.read ? '重置自定义配色' : '恢复默认')}
            </button>
          </div>
        </div>
      </details></div></header>
    {error && <div className="notice" role="alert">{t(error)}<button onClick={()=>location.reload()}>{t("重新载入")}</button></div>}
    {!currentId ? <LibraryWorkspace t={t} documents={documents} folders={folders} onChange={updateLibrary}/> : <div className="workspace"
      style={{'--notes-width': notesWidth === null ? undefined : `${notesWidth}px`,
        '--outline-width': outlineWidth === null ? undefined : `${outlineWidth}px`} as React.CSSProperties}>
      <div className="outline-shell" data-expanded={outline}>
        <h2 className="outline-title">
          {(currentId || !outline) ? <button type="button" className="left-view-switch"
            ref={!outline ? outlineControl : undefined}
            aria-label={!outline ? t(library ? "展开阅读库" : "展开目录") : undefined}
            title={t(outline ? (library ? "切换到目录" : "切换到阅读库") : (library ? "展开阅读库" : "展开目录"))}
            onClick={event=>{
              if (outline) setLibrary(!library);
              else toggleOutlineFromLeft(event);
            }}>
            {t(library ? "阅读库" : "目录")}
            {currentId && <PanelActionIcon action={outline ? 'switch' : 'expand'}/>}
          </button> : t("阅读库")}
          {library && <small> {documents.length}</small>}
        </h2>
        <nav className={`library ${library ? 'reading-library' : 'answer-outline'}`}
          aria-label={t(library ? "阅读库" : "目录")} inert={!outline}>
          <PanelResize panel="outline" label={t(library ? "调整阅读库宽度" : "调整回答目录宽度")} direction={1} resize={resizeOutline}/>
          <div className="outline-scroll" ref={outlineScroll}>
            <div className="outline-heading">
              <button type="button" ref={outline ? outlineControl : undefined}
                className="panel-action-button" title={t(library ? "收起阅读库" : "收起目录")}
                aria-label={t(library ? "收起阅读库" : "收起目录")} aria-expanded={true}
                onClick={toggleOutlineFromLeft}><PanelActionIcon action="collapse"/></button>
            </div>
            {library ? <LibraryList t={t} documents={documents} folders={folders} currentId={currentId} currentReadPercent={reading.blockProgress?.size ? reading.readPercent : undefined} onChange={updateLibrary}/> : sections.map(({heading})=>{
          const title = heading.content.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*|__|`/g,'');
          const {read, total} = sectionProgress.get(heading.id)!;
          const percent = total ? read / total * 100 : 0;
          const displayPercent = read === total && total ? 100 : Math.min(99, Math.round(percent));
          return <button key={heading.id} draggable onDragStart={event=>startPreviewDrag(event,sectionDragType,heading.id)}
                onDragEnd={endPreviewDrag} className="left-panel-item" aria-current={currentHeading === heading.id ? "location" : undefined} title={`${t("已读")} ${displayPercent}%`} style={{
              color: `color-mix(in srgb, var(--al-read) ${percent}%, var(--al-unread))`,
              paddingInlineStart: 10 + Math.max(0, (heading.level || 1) - (sections[0].heading.level || 1)) * 10}}
              onClick={()=>container.current?.querySelector(`[data-block-id="${heading.id}"]`)?.scrollIntoView({block:'start'})}>{title}</button>

        })}</div>
          {!library && doc && <RelationshipGraph key={doc.id} id={doc.id} english={language==='en'} revision={doc.replies} library={documents}/>}
        </nav>
      </div>
      {<>
        <main className="answer-document" ref={container}
          onContextMenuCapture={event=>{
            if (!hostDraft && !reading.selected) return;
            event.preventDefault();
            event.stopPropagation();
            hostDraft?.cancel();
            setHostDraft(null);
            reading.clearSelection();
          }}
          onPointerDown={event=>{pointerStart.current={x:event.clientX,y:event.clientY};}}
          onClick={event=>{
          const start = pointerStart.current;
          pointerStart.current = null;
          if (start && Math.hypot(event.clientX-start.x,event.clientY-start.y)>5) return;
          const target = event.target;
          if (!(target instanceof Element) || target.closest('button, a, input, textarea, select, [role="button"], mark, [data-annotation-id]')) return;
          const insideBlock = target.closest('[data-block-id]');
          if (insideBlock && !window.getSelection()?.isCollapsed) return;
          hostDraft?.cancel();
          setHostDraft(null);
          reading.clearSelection();
        }}>{doc ? <Viewer ref={viewer} blocks={blocks} markdown={doc.markdown} annotations={notes}
          onAddAnnotation={annotation=>mutate({op:'upsert',annotation})} onSelectAnnotation={selectQuestionFromBody} selectedAnnotationId={selectedNote}
          mode="selection" inputMethod="drag" clickAWord={false} taterMode={false} maxWidth={880} allowImages={false}
          quickLabels={false} disableCodePathValidation onHostDraft={onDraft} onDeleteAnnotation={id=>mutate({op:'delete',id})}
          onEditAnnotation={(id,updates)=>{const old=notes.find(n=>n.id===id);if(old)mutate({op:'upsert',annotation:{...old,...updates}});}}/> : <div className="loading">{t("正在打开回答…")}</div>}
          {doc?.sequence && !doc.ancestors?.length && <footer className="chapter-navigation">
            <nav aria-label={t('前后篇')}>
              {doc.sequence.previous && <a href={'/reader/'+encodeURIComponent(doc.sequence.previous.id)}>
                {t('上一篇')} · {doc.sequence.previous.title}
              </a>}
              {doc.sequence.next ? <a href={'/reader/'+encodeURIComponent(doc.sequence.next.id)}>
                {t('下一篇')} · {doc.sequence.next.title}
              </a> : !nextDraft && <button type="button" onClick={()=>{setNextDraft({markdown:''});setNextError('');}}>
                {t('粘贴添加下一篇')}
              </button>}
            </nav>
            {nextDraft && !doc.sequence.next && <form className="composer" onSubmit={event=>void addNextChapter(event,nextTitle.trim())}>
              <textarea autoFocus aria-label={t('粘贴 Markdown 回答')} placeholder={t('在这里粘贴回答…')}
                value={nextDraft.markdown} readOnly={nextSaving}
                onChange={event=>setNextDraft({...nextDraft,markdown:event.target.value})}/>
              <label>{t('文档标题')} <input maxLength={200} value={nextTitle} readOnly={nextSaving}
                onChange={event=>setNextDraft({...nextDraft,title:event.target.value})}/></label>
              {nextError && <p role="alert">{t(nextError)}</p>}
              <div className="line">
                <button type="button" disabled={nextSaving} onClick={()=>setNextDraft(null)}>{t('取消')}</button>
                <button type="submit" className="primary" disabled={nextSaving || !nextDraft.markdown.trim()}>{t('保存下一篇')}</button>
              </div>
            </form>}
          </footer>}
        </main>
        <aside className="notes-panel" data-section-drop={sectionDrop || undefined}
          onDragOver={event=>{
            const types = event.dataTransfer.types;
            if (!types.includes('Files') && (!draggedItem.current || !types.includes(draggedItem.current.type))) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setSectionDrop(true);
          }}
          onDragLeave={event=>{
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setSectionDrop(false);
            }
          }}
          onDrop={event=>{
            const item = draggedItem.current;
            endPreviewDrag();
            if (event.dataTransfer.types.includes('Files')) {
              event.preventDefault();
              const files = event.dataTransfer.files;
              const request = ++pdfRequest.current;
              if (files.length !== 1 || (!/\.pdf$/i.test(files[0].name) && files[0].type !== 'application/pdf')) {
                setPreviewError('请拖入一个 PDF 文件');
                return;
              }
              ++previewRequest.current;
              setPreviewError('');
              void showPdf({id:crypto.randomUUID(),name:files[0].name,blob:files[0]},request,true);
              return;
            }
            if (!item || event.dataTransfer.getData(item.type) !== item.id) return;
            event.preventDefault();
            if (item.type === parentDragType && doc?.ancestors?.some((ancestor: {id:string})=>ancestor.id === item.id)) {
              if (pdfPreview) closePdf();
              else ++pdfRequest.current;
              void openParentPreview(item.id);
            } else if (item.type === sectionDragType && sections.some(({heading})=>heading.id === item.id)) {
              if (pdfPreview) closePdf();
              else ++pdfRequest.current;
              setSectionView(item.id);
            }
          }}>
          <PanelResize panel="notes" label={t("调整疑问栏宽度")} direction={-1} resize={resizeNotes}/>
          {previewError && <p role="alert">{t(previewError)}</p>}
          <div className="notes-overview" hidden={!!activeReply || !!sectionJump || !!pdfPreview}>
          <div className="progress-card">
          <div className="line"><h2>{t("阅读进度")}</h2><strong>{reading.percent}%</strong></div>
          <progress className="reading-progress" aria-label={t("阅读进度")} value={reading.percent} max={100}/>
          <div className="legend"><span className="legend-read"><i/>{t("已读")}</span><span><i/>{t("未读")}</span></div>
          {reading.status && <div className="save-status" role="status">{t(reading.status)}</div>}
          {reading.status.includes('未保存')&&<button onClick={reading.retry}>{t("重试保存")}</button>}</div>
          <div className="notes-title"><h2>{t("我的疑问")} <small>{notes.filter(n=>(n as any).resolved).length}/{notes.length} {t("已解决")}</small></h2><div className="header-actions"><button onClick={()=>startComment(true)}>{t("＋ 整体疑问")}</button>
          <button type="button" aria-expanded={importReplies} disabled={!copyableQuestions.length} onClick={()=>setImportReplies(!importReplies)}>{t("导入回复")}</button></div></div>
          {importReplies && doc && <ReplyImport t={t} doc={doc} documents={documents} questions={copyableQuestions}
            onSaved={replies=>setDoc((old:any)=>({...old,replies}))} onClose={()=>setImportReplies(false)}/>}
          {!composerAnchor && questionComposer}
          {copyableQuestions.length > 0 && <div className="line question-selection">
            <small aria-live="polite">{language === "en" ? `${checkedNotes.length} selected` : `已选 ${checkedNotes.length} 条`}</small>
            <button disabled={checkedNotes.length === copyableQuestions.length} onClick={()=>chooseQuestions(copyableQuestions.map(note=>note.id))}>{t("全选")}</button>
            <button disabled={!checkedNotes.length} onClick={()=>chooseQuestions([])}>{t("清空")}</button>
          </div>}
          <div className="notes-list" ref={notesList}>{notes.map(note=><article key={note.id} className={'note-card'+(selectedNote===note.id?' selected':'')} onClick={()=>{
              setSelectedNote(note.id);
              if (copyableQuestions.includes(note) && !checkedQuestions.has(note.id)) {
                chooseQuestions([...checkedQuestions,note.id]);
              }
            }} onDoubleClick={event=>{
              if (event.target instanceof Element && event.target.closest('button, a, input, label')) return;
              const reply = replies.findLast(item => item.questionId === note.id);
              if (reply) {
                openReply(reply);
                jumpToQuestion(note);
              }
            }}>
            <div className="note-context">
              <QuestionQuote markdown={quoteFor(note)}/>
              <p>{note.text}</p>
            </div>
            {replies.filter(reply=>reply.questionId===note.id).map(reply=>
              <button key={reply.id} type="button" className="linked-reply" data-reply-id={reply.id} onClick={event=>{
                event.stopPropagation();
                openReply(reply,event.currentTarget);
                jumpToQuestion(note);
              }}>{t("查看回复")}{reply.title ? ' · ' + reply.title : ''}</button>)}
            <div className="note-actions">
            {copyableQuestions.includes(note) && <label className="question-check" title={t("纳入提问")} onClick={event=>event.stopPropagation()}>
              <input type="checkbox" aria-label={t("选择疑问") + ": " + note.text} checked={checkedQuestions.has(note.id)}
                onChange={event=>chooseQuestions(event.target.checked ? [...checkedQuestions, note.id] : [...checkedQuestions].filter(id=>id!==note.id))}/>
            </label>}
              <button disabled={saving} onClick={e=>{e.stopPropagation();mutate({op:"upsert",annotation:{...note,resolved:!(note as any).resolved}});}}>{t((note as any).resolved?"重新打开":"标为已解决")}</button>
              <button onClick={e=>{e.stopPropagation();setComposerAnchor(null);setComposer(note);setText(note.text||'');}}>{t("编辑")}</button>
              <button disabled={saving} onClick={e=>{e.stopPropagation();mutate({op:'delete',id:note.id},()=>{viewer.current?.removeHighlight(note.id);chooseQuestions([...checkedQuestions].filter(id=>id!==note.id));});}}>{t("删除")}</button></div></article>)}
            {!notes.length&&!composer&&<p className="empty-notes">{t("选中不懂的文字，点“添加疑问”。批注和阅读进度会自动保存在 OneDrive。")}</p>}</div>
          <div className="copy-panel"><div className="save-status" role="status">{t(saveMessage)}</div>
            {failed&&<button onClick={()=>mutate(failed.operation,failed.onSuccess)}>{t("重试保存批注")}</button>}
            <div className="copy-action">
            <button ref={copyControl} className="primary copy-button" disabled={saving || !checkedNotes.length}
              hidden={showDetailPicker} aria-expanded={showDetailPicker}
              onClick={()=>setChoosingDetail(true)}>{t("复制疑问给 ChatGPT")}</button>
            {showDetailPicker && <fieldset className="answer-detail-picker" aria-label={t("选择回答详略")} onKeyDown={event=>{
              if (event.key === 'Escape') {
                event.stopPropagation();
                closeDetailPicker();
              }
            }}>
              {answerDetailLevels.map(({label},index)=><button key={label} type="button" ref={index===2 ? standardDetail : undefined}
                disabled={saving} onClick={()=>copyQuestions(index)}>{t(label)}</button>)}
            </fieldset>}
            </div>
            <p role="status">{t(copyMessage)}</p>
            {copyText&&<textarea readOnly aria-label={t("手动复制疑问")} value={copyText}/>}</div>
          </div>
          {activeReply && <section key={activeReply.id} className="reply-reader" hidden={!!sectionJump || !!pdfPreview} aria-labelledby="reply-reader-title">
            <header className="reply-reader-header">
              <h2 id="reply-reader-title">{activeReply.title || t("回复")}</h2>
              <div className="reply-reader-header-actions">
                {activeReply.childDocumentId && <a href={'/reader/'+activeReply.childDocumentId}>{t("深入阅读")}</a>}
                <button ref={closeReplyControl} type="button" className="panel-action-button" title={t("收起回复")} aria-label={t("收起回复")} onClick={()=>setReplyView('')}><PanelActionIcon action="close"/></button>
              </div>
            </header>
            <div ref={replyScroll} className="reply-reader-scroll">
              <RenderedMarkdown className="linked-reply-body" markdown={activeReply.body}/>
              <div className="linked-reply-actions">
                {activeReply.sourceId && <a href={'/reader/'+encodeURIComponent(activeReply.sourceId)}>{t("打开完整回复")}</a>}
                <button type="button" className="panel-action-button" title={t("收起回复")} aria-label={t("收起回复")} onClick={()=>setReplyView('')}><PanelActionIcon action="close"/></button>
              </div>
            </div>
          </section>}
          {sectionJump && doc && <section className="reply-reader" hidden={!!pdfPreview} aria-labelledby="section-reader-title">
            <header className="reply-reader-header">
              <h2 id="section-reader-title">{(sectionJump.parent ?? doc).title}</h2>
              <div className="reply-reader-header-actions">
                <button type="button" className="panel-action-button" title={t("关闭阅读窗")} aria-label={t("关闭阅读窗")} onClick={()=>setSectionView(null)}><PanelActionIcon action="close"/></button>
              </div>
            </header>
            <div ref={sectionScroll} className="reply-reader-scroll section-reader-scroll" tabIndex={0} aria-labelledby="section-reader-title">
              <RenderedMarkdown className="linked-reply-body" markdown={(sectionJump.parent ?? doc).markdown}
                resolveImage={src=>({kind:'src',src:/^(https?:|data:|blob:)/i.test(src) ? src :
                  `/api/reader/documents/${encodeURIComponent((sectionJump.parent ?? doc).id)}/asset?path=${encodeURIComponent(src)}`})}/>
              <div ref={sectionEnd} aria-hidden="true"/>
            </div>
          </section>}
          {pdfPreview && <section className="reply-reader" aria-labelledby="pdf-reader-title">
            <header className="reply-reader-header">
              <h2 id="pdf-reader-title">{pdfPreview.name}</h2>
              <div className="reply-reader-header-actions">
                <button type="button" className="panel-action-button" title={t("关闭阅读窗")}
                  aria-label={t("关闭阅读窗")} onClick={()=>{setPreviewError('');closePdf();}}><PanelActionIcon action="close"/></button>
              </div>
            </header>
            <PdfPages key={pdfPreview.id} file={pdfPreview} positionKey={pdfPositionKey} t={t}/>
          </section>}
        {doc && <EquationReader key={doc.id} main={doc} section={sectionJump ? sectionJump.parent ?? doc : undefined} english={language==='en'}
            reply={activeReply ? {id:activeReply.childDocumentId || activeReply.id,title:activeReply.title || t("回复"),markdown:activeReply.body}:undefined}/>}
        </aside>
      </>}
    </div>}
    {headingTargets.map(target=>{
      const id = target.dataset.blockId!;
      const section = sections.find(({heading})=>heading.id===id);
      if (!section) return null;
      const {heading} = section;
      const {read, total} = sectionProgress.get(id)!;
      const actions = read === 0 ? [true] : read === total ? [false] : [true,false];
      return createPortal(<span className="heading-actions annotation-exclude" data-pinpoint-ignore="" data-print-hide="">
        <button type="button" className="heading-question" title={t("对本节添加疑问")}
          aria-label={`${t("对本节添加疑问")}: ${heading.content}`}
          onPointerDown={event=>event.preventDefault()}
          onClick={event=>{event.stopPropagation();startSectionComment(section,target);}}>?</button>
        {actions.map(isRead=>{
          const label = t(isRead ? "标记本节全部已读" : "将本节改回未读");
          return <button key={String(isRead)} type="button" className={isRead ? "heading-read" : "heading-unread"}
            disabled={!reading.ready} title={label} aria-label={`${label}: ${heading.content}`}
            onPointerDown={event=>event.preventDefault()}
            onClick={event=>{event.stopPropagation(); markSection(id,isRead);}}><ReadingActionIcon isRead={isRead}/></button>;
        })}
      </span>, target, id);
    })}
    {composerAnchor && questionComposer}
    {currentId&&reading.selected&&!composerAnchor&&<div ref={selectionToolbar} className="reading-toolbar" role="toolbar" aria-label={t("选区操作")} onPointerDown={e=>e.preventDefault()}>
      <span>{t("已保留选区")}</span><button type="button" title={t("标记已读")} aria-label={t("标记已读")} onClick={()=>{reading.mark(true);hostDraft?.cancel();}}><ReadingActionIcon isRead={true}/></button>
      <button type="button" title={t("改回未读")} aria-label={t("改回未读")} onClick={()=>{reading.mark(false);hostDraft?.cancel();}}><ReadingActionIcon isRead={false}/></button><button className="primary" onClick={()=>startComment()}>{t("添加疑问")}</button></div>}
  </div>;
}

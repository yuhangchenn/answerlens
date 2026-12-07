import {GlobalPromptMenu} from './GlobalPromptMenu';
import {PdfExport} from './PdfExport';
import {localReadingDefault,readingPreference} from './preferences';
import {loadHeatSettings,saveHeatSettings,useReadingEstimate,type HeatSettings} from './useReadingEstimate';
import {Tooltip} from '@plannotator/ui/components/Tooltip';
import {indexBlock} from './reading.js';
import {ReadingTip} from './ReadingTip';
import {PreviewMarkdown,ReadingPane,type PreviewSource} from './ReadingPane';
import {DiagramRepairs,type DiagramRepairEntry} from './DiagramRepairs';
import {PanelActionIcon} from './PanelActionIcon';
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
import {EquationReader,type EquationPreview} from './EquationReader';
import {RelationshipGraph} from './RelationshipGraph';
import {api} from './api';
import {useReading, chapterStartParam, defaultReadingKeys, formatReadingKey, loadReadingKeys, readingKey, readingKeysStorage} from './useReading';
import {ReplyImport} from './ReplyImport';
import {RenderedMarkdown} from '@plannotator/ui/components/RenderedMarkdown';
import {standardDetailLevel, defaultDetailInstruction, answerDetailLevels, formatQuestions, questionQuote} from './questions.js';

const currentId=decodeURIComponent(/^\/reader\/([^/]+)$/.exec(location.pathname)?.[1] || '');
const paneTransferParam='pane-transfer';
type PaneTransfer =
  | {kind:'notes'}
  | {kind:'section';sourceId:string;headingId:string;top:number}
  | {kind:'reply';sourceId:string;replyId:string;top:number}
  | {kind:'pdf';sourceId:string;fileId:string}
  | {kind:'equation';preview:EquationPreview};

function incomingPaneTransfer(): PaneTransfer|null {
  const token=new URLSearchParams(location.search).get(paneTransferParam);
  if (!token) return null;
  try {
    const stored=JSON.parse(sessionStorage.getItem('answerlens-pane-transfer:'+token) ?? 'null');
    return stored?.destination === currentId ? stored.pane : null;
  } catch {return null;}
}
configurePlannotatorUI({clickAWord:false,webmcp:{enabled:false},skillReferenceExport:false,
  imageSrcResolver:(src:string)=>/^(https?:|data:|blob:)/i.test(src)?src:`/api/reader/documents/${currentId}/asset?path=${encodeURIComponent(src)}`});
function normalizeNotes(snapshot:any):Annotation[] {
  return [...(snapshot?.annotations || []),...(snapshot?.codeAnnotations || []).map((a:any)=>({...a,
    type:'COMMENT',originalText:a.originalText || a.selectedText || '',text:a.text || a.comment || '',blockId:a.blockId || 'block-0'}))];
}
function usePanelWidth(panel: string, min: number, viewportFraction: number) {
  const key = `answerlens-${panel}-width`;
  const [width,setWidth] = useState(() => {
    const saved = Number(readingPreference(key));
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
        if (event.button !== 0 || event.isPrimary === false) return;
        event.preventDefault();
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

type SavedReply = {documentHash?:string; diagrams?:DiagramRepairEntry[]; childDocumentId?:string; id: string; questionId: string; title?: string; body: string; sourceId?: string};

const mintPalette = {id:'mint-green',label:'薄荷绿',dark:'#6ebe9b',light:'#806037'};
const accentPalettes = [
  {id:'desert-gold',label:'沙漠金',dark:'#c8b185',light:'#806037'},
  mintPalette,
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

function QuestionAction({label,icon,className='',...props}: React.ComponentPropsWithoutRef<'button'> & {
  label:string; icon:React.ComponentProps<typeof PanelActionIcon>['action'];
}) {
  return <Tooltip content={label} wide>
    <button {...props} type="button" className={`question-action ${className}`} aria-label={label}>
      <PanelActionIcon action={icon}/>
    </button>
  </Tooltip>;
}

function ReadingActionIcon({isRead}: {isRead: boolean}) {
  return isRead ? '✓' :
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 3v7h-7M20.7 10a9 9 0 1 0 0 4"/>
    </svg>;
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
  const [outlineWidth,resizeOutline] = usePanelWidth('outline', 150, 0.4);
  const [themePreference,setThemePreference] = useState<'light' | 'dark' | 'system'>(() => {
    const saved = readingPreference('answerlens-theme');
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
  const [accentId,setAccentId] = useState(() => readingPreference('answerlens-accent'));
  const accent = accentPalettes.find(palette=>palette.id===accentId) ?? (theme === 'dark' ? mintPalette : accentPalettes[0]);
  const mintDark = theme === 'dark' && accent === mintPalette;
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    document.documentElement.classList.toggle('mint-dark', mintDark);
    if (accent === accentPalettes[0]) return;
    style.setProperty('--al-accent', accent[theme]);
    style.setProperty('--al-selected', `color-mix(in srgb, var(--al-accent) ${theme==='dark'?14:10}%, transparent)`);
    return () => {
      style.removeProperty('--al-accent');
      style.removeProperty('--al-selected');
    };
  }, [accent, theme, mintDark]);
  const [language,setLanguage] = useState<Language>(() => readingPreference('answerlens-language') === 'en' ? 'en' : 'zh-CN');
  const [replyLanguage,setReplyLanguage] = useState<Language>(() =>
    readingPreference('answerlens-prompt-language') === 'en' ? 'en' : 'zh-CN');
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
  const defaultUnread = mintDark ? '#d2d7e1' : theme === 'light' ? '#806037' : '#c8b185';
  const defaultRead = mintDark ? mintPalette.dark : theme === 'light' ? '#29313d' : '#d5d9e0';
  const [followTheme, setFollowTheme] = useState(() => ({
    unread: readingPreference('answerlens-unread-follows-theme') === '1',
    read: readingPreference('answerlens-read-follows-theme') === '1',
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
      const saved = readingPreference(`answerlens-${kind}-color-${theme}`);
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
  const [replyTarget, setReplyTarget] = useState<{documentId: string; questionId: string} | null>(null);
  const [importReplies, setImportReplies] = useState(false);
  const [hostDraft,setHostDraft]=useState<HostDraft|null>(null),[composer,setComposer]=useState<any>(null),[text,setText]=useState('');
  const [expandedResolved,setExpandedResolved]=useState<Set<string>>(()=>new Set());
  function showResolved(id:string, expanded:boolean){
    setExpandedResolved(previous=>{const next=new Set(previous); if(expanded) next.add(id); else next.delete(id); return next;});
  }
  const [selectedNote,setSelectedNote]=useState<string|null>(null),[saving,setSaving]=useState(false),[saveMessage,setSaveMessage]=useState('');
  const [copyMessage,setCopyMessage]=useState(''),[copyText,setCopyText]=useState(''),[library,setLibrary]=useState(!currentId);
  const [failed,setFailed]=useState<any>(null);
  const container=useRef<HTMLDivElement>(null),viewer=useRef<ViewerHandle>(null),docRef=useRef<any>(null),busyRef=useRef(false);
  const pointerStart=useRef<{x:number;y:number}|null>(null);
  docRef.current=doc;busyRef.current=saving;
  const [contentsOpen,setContentsOpen]=useState(()=>readingPreference('answerlens-contents-open')!=='false');
  const contentsLabel=language==='en'?(contentsOpen?'Collapse contents list':'Expand contents list'):(contentsOpen?'收起目录列表':'展开目录列表');
  const [outline,setOutline]=useState(true);
  const [notationSearchRequested,setNotationSearchRequested]=useState(false);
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
  const [questionHover,setQuestionHover]=useState<{id:string;x:number;y:number}|null>(null);
  const hoveredQuestion=questionHover && notes.find(note=>note.id===questionHover.id)?.text;
  function findHoveredQuestion(target:EventTarget|null) {
    if (!(target instanceof Element)) return undefined;
    const mark=target.closest('.comment:is([data-bind-id], [data-highlight-id], [data-highlight-id-extra])');
    if (!mark || !container.current?.contains(mark)) return undefined;
    const ids=[mark.getAttribute('data-bind-id'),mark.getAttribute('data-highlight-id'),
      ...(mark.getAttribute('data-highlight-id-extra') ?? '').split(';')];
    return ids.find(id=>id && notes.some(note=>note.id===id && note.text?.trim()));
  }
  useEffect(()=>{
    if (!questionHover) return;
    const dismiss=()=>setQuestionHover(null);
    function onEscape(event:KeyboardEvent) {
      if (event.key==='Escape') dismiss();
    }
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('blur',dismiss);
    window.addEventListener('keydown',onEscape);
    return ()=>{
      window.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('blur',dismiss);
      window.removeEventListener('keydown',onEscape);
    };
  },[questionHover]);
  const [paneTransfer]=useState(incomingPaneTransfer);
  const [carriedReply,setCarriedReply]=useState<{owner:string;reply:SavedReply;top:number}|null>(null);
  const equationCapture=useRef<()=>EquationPreview|null>(null);
  const replyViewKey = `answerlens-reply-view:${encodeURIComponent(currentId)}`;
  const [replyId,setReplyId] = useState(() => paneTransfer ? '' : localStorage.getItem(replyViewKey));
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
  const nextChapterInput = useRef<HTMLTextAreaElement>(null);
  function openNextChapter() {
    if (nextDraft) {
      nextChapterInput.current?.scrollIntoView({block:'center'});
      nextChapterInput.current?.focus({preventScroll:true});
      return;
    }
    setNextDraft({markdown:''});
    setNextError('');
  }
  const addNextChapterButton = <button type="button" onClick={openNextChapter}>{t('粘贴添加下一篇')}</button>;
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
  const activeReply = carriedReply?.reply ?? (replyId === null
    ? replies.find(reply => localStorage.getItem(
      `answerlens-reply-open:${encodeURIComponent(currentId)}:${encodeURIComponent(reply.id)}`) === '1')
    : replies.find(reply => reply.id === replyId));
  const replySource = activeReply && {
    id:activeReply.childDocumentId || activeReply.id,
    title:activeReply.title || t("回复"),
    markdown:activeReply.body,
    documentHash:activeReply.documentHash,
    diagrams:activeReply.diagrams,
  };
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
    setCarriedReply(null);
    if (!carriedReply || id) localStorage.setItem(replyViewKey, id);
    setReplyId(id);
  }
  const [sectionJump, setSectionJump] = useState<{
    id: string; source?: PreviewSource & {title:string;documentHash:string}; restoreScroll?: boolean; transferTop?:number;
  } | null>(null);
  const previewRequest = useRef(0);
  const [previewError, setPreviewError] = useState('');
  const [sectionDrop, setSectionDrop] = useState(false);
  const draggedItem = useRef<{type: string; id: string} | null>(null);
  const [libraryChapterDrag,setLibraryChapterDrag]=useState('');
  const [chapterDropError,setChapterDropError]=useState<{direction:'previous'|'next';documentId:string;inGraph:boolean;message:string}|null>(null);
  const chapterLinkPending=useRef(false);
  const sectionScroll = useRef<HTMLDivElement>(null);
  const sectionEnd = useRef<HTMLDivElement>(null);
  const sectionDragType = 'application/x-answerlens-heading';
  const [equationGeneration,setEquationGeneration]=useState(0);
  function dismissEquationPreview(){
    sessionStorage.removeItem('answerlens-equation:'+currentId);
    setEquationGeneration(n=>n+1);
  }
  const parentDragType = 'application/x-answerlens-parent';
  const documentPreviewDragType = 'application/x-answerlens-document-preview';
  const [pdfPreview,setPdfPreview] = useState<OpenPdf | null>(null);
  const pdfRequest = useRef(0);
  const pdfWrites = useRef<Promise<unknown>>(Promise.resolve());
  const [pdfOwner,setPdfOwner]=useState(paneTransfer?.kind==='pdf' ? paneTransfer.sourceId : currentId);
  const pdfPositionKey = `answerlens-pdf-position:${encodeURIComponent(pdfOwner)}`;
  function writePdf(work:(store:IDBObjectStore)=>IDBRequest) {
    const write = pdfWrites.current.catch(()=>{}).then(()=>pdfStorage('readwrite',work));
    pdfWrites.current = write;
    return write;
  }
  function closePdf() {
    ++pdfRequest.current;
    setPdfPreview(null);
    if (pdfOwner === currentId && !(paneTransfer?.kind === 'pdf' && paneTransfer.fileId === pdfPreview?.id)) void writePdf(store=>store.delete(currentId)).catch(()=>setPreviewError('无法保存 PDF 阅读窗'));
    setPdfOwner(currentId);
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
        setPdfOwner(currentId);
        try {await writePdf(store=>store.put(file,currentId));}
        catch {if (request === pdfRequest.current) setPreviewError('无法保存 PDF 阅读窗');}
      }
    } catch {
      if (request === pdfRequest.current) setPreviewError('无法打开 PDF');
    }
  }
  useEffect(()=>{
    if (!currentId || (paneTransfer && paneTransfer.kind !== 'pdf')) return;
    const request = ++pdfRequest.current;
    const transferredPdf = paneTransfer?.kind === 'pdf' ? paneTransfer : null;
    void pdfStorage('readonly',store=>store.get(transferredPdf?.sourceId ?? currentId)).then(file=>{
      if (request !== pdfRequest.current) return;
      if (file && (!transferredPdf || file.id === transferredPdf.fileId)) void showPdf(file,request,false);
      else if (transferredPdf) setPreviewError('无法恢复右栏预览');
    }).catch(()=>{if (transferredPdf && request === pdfRequest.current) setPreviewError('无法恢复右栏预览');});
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
    setLibraryChapterDrag('');
    setSectionDrop(false);
  }
  const replyScroll = useRef<HTMLDivElement>(null);
  const paneKey = `answerlens-pane:${encodeURIComponent(currentId)}`;
  const sectionViewKey = `${paneKey}:section`;
  const sectionScrollKey = `${paneKey}:section-scroll`;
  async function openDocumentPreview(id: string, kind: 'parent' | 'library', savedHash?: string) {
    const request = ++previewRequest.current;
    setPreviewError('');
    let source;
    try {
      source = await api('/documents/' + encodeURIComponent(id));
    } catch {
      if (request === previewRequest.current) setPreviewError(kind === 'parent' ? '无法打开父文档' : '无法在右栏打开文档');
      return;
    }
    if (request !== previewRequest.current) return;
    if (kind === 'library' && savedHash === undefined) {
      if (pdfPreview) closePdf();
      else ++pdfRequest.current;
      dismissEquationPreview();
    }
    const restoreScroll = savedHash === source.documentHash;
    try {
      if (!restoreScroll) localStorage.removeItem(sectionScrollKey);
      localStorage.setItem(sectionViewKey, JSON.stringify({[kind === 'parent' ? 'parentId' : 'libraryId']:id, hash:source.documentHash}));
    } catch {}
    setSectionJump({id, source, restoreScroll});
  }
  function setSectionView(id: string | null) {
    ++previewRequest.current;
    setPreviewError('');
    if (!id && sectionJump?.transferTop !== undefined) {
      setSectionJump(null);
      return;
    }
    try {
      localStorage.removeItem(sectionScrollKey);
      if (id) localStorage.setItem(sectionViewKey, JSON.stringify({id, hash:doc?.documentHash}));
      else localStorage.removeItem(sectionViewKey);
    } catch {}
    setSectionJump(id ? {id} : null);
  }
  useLayoutEffect(() => {
    if (paneTransfer) return;
    ++previewRequest.current;
    endPreviewDrag();
    setSectionJump(null);
    if (!doc?.documentHash) return;
    try {
      const saved = JSON.parse(localStorage.getItem(sectionViewKey) ?? 'null');
      if (typeof saved?.libraryId === 'string' && typeof saved.hash === 'string') {
        void openDocumentPreview(saved.libraryId,'library',saved.hash);
      } else if (saved?.parentId) {
        if (doc.ancestors?.some((ancestor: {id:string})=>ancestor.id === saved.parentId)) {
          void openDocumentPreview(saved.parentId,'parent',saved.hash);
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
    if (sectionJump.transferTop !== undefined) {
      end.style.height = `${Math.max(0, Math.ceil(sectionJump.transferTop + scroll.clientHeight - scroll.scrollHeight))}px`;
      scroll.scrollTop = sectionJump.transferTop;
      return;
    }
    if (sectionJump.source) {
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
  usePaneScroll(sectionScroll, sectionJump && sectionJump.transferTop === undefined && !pdfPreview ? sectionScrollKey : null);
  usePaneScroll(replyScroll, doc && activeReply && !carriedReply && !sectionJump && !pdfPreview ? `${paneKey}:reply:${activeReply.id}` : null);
  usePaneScroll(notesList, doc && !activeReply && !sectionJump && !pdfPreview ? `${paneKey}:notes` : null);
  useLayoutEffect(()=>{
    if (carriedReply && replyScroll.current) replyScroll.current.scrollTop=carriedReply.top;
  },[carriedReply]);

  useEffect(()=>{
    const url=new URL(location.href);
    const token=url.searchParams.get(paneTransferParam);
    if (token) {
      url.searchParams.delete(paneTransferParam);
      history.replaceState(history.state,'',url);
      sessionStorage.removeItem('answerlens-pane-transfer:'+token);
    }
  },[]);

  useEffect(()=>{
    if (!doc?.id || (paneTransfer?.kind !== 'section' && paneTransfer?.kind !== 'reply')) return;
    const request=++previewRequest.current;
    api('/documents/'+encodeURIComponent(paneTransfer.sourceId)).then(source=>{
      if (request !== previewRequest.current) return;
      if (paneTransfer.kind === 'section') {
        if (!source?.documentHash) throw Error('Missing preview');
        setSectionJump({id:paneTransfer.headingId,source,transferTop:paneTransfer.top});
      } else {
        const reply=source?.replies?.find((item:SavedReply)=>item.id===paneTransfer.replyId);
        if (!reply) throw Error('Missing reply');
        setCarriedReply({owner:paneTransfer.sourceId,reply,top:paneTransfer.top});
      }
    }).catch(()=>{if (request === previewRequest.current) setPreviewError('无法恢复右栏预览');});
    return ()=>{if (request === previewRequest.current) ++previewRequest.current;};
  },[doc?.id,paneTransfer]);

  function openMiddleDocument(destination:string) {
    let pane:PaneTransfer={kind:'notes'};
    const equation=equationCapture.current?.();
    if (equation) pane={kind:'equation',preview:equation};
    else if (pdfPreview) pane={kind:'pdf',sourceId:pdfOwner,fileId:pdfPreview.id};
    else if (sectionJump) pane={kind:'section',sourceId:sectionJump.source?.id ?? currentId,
      headingId:sectionJump.id,top:sectionScroll.current?.scrollTop ?? 0};
    else if (activeReply) pane={kind:'reply',sourceId:carriedReply?.owner ?? currentId,
      replyId:activeReply.id,top:replyScroll.current?.scrollTop ?? 0};
    const path='/reader/'+encodeURIComponent(destination);
    const token=crypto.randomUUID();
    try {
      sessionStorage.setItem('answerlens-pane-transfer:'+token,JSON.stringify({destination,pane}));
    } catch {
      if (pane.kind !== 'notes') {
        setPreviewError('无法保留右栏预览');
        return;
      }
      location.assign(path);
      return;
    }
    location.assign(path+'?'+paneTransferParam+'='+token);
  }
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
    setCopyText('');
    setCopyMessage('');
  }
  const blocks=useMemo(()=>parseMarkdownToBlocks(doc?.markdown || ''),[doc?.markdown]);
  const sections = useMemo(() => blocks.flatMap((heading, start) => {
    if (heading.type !== 'heading') return [];
    const level = heading.level || 1;
    const end = blocks.findIndex((block, index) =>
      index > start && block.type === 'heading' && (block.level || 1) <= level);
    const parent = blocks.slice(0,start).reverse().find(block=>block.type==='heading' && (block.level || 1)<level);
    return [{heading, parentId:parent?.id, endLine: end < 0 ? undefined : blocks[end].startLine - 1, blockIds: blocks.slice(start, end < 0 ? blocks.length : end).map(block => block.id)}];
  }), [blocks]);
  const [readingCursorColor, setReadingCursorColor] = useState(() => {
    const saved = readingPreference('answerlens-reading-cursor-color') ?? '';
    return /^#[a-f0-9]{6}$/i.test(saved) ? saved : '';
  });
  function updateReadingCursorColor(color: string) {
    if (color) localStorage.setItem('answerlens-reading-cursor-color', color);
    else if (localReadingDefault('answerlens-reading-cursor-color')) localStorage.setItem('answerlens-reading-cursor-color','');
    else localStorage.removeItem('answerlens-reading-cursor-color');
    setReadingCursorColor(color);
  }
  const [centerReadingCursor, setCenterReadingCursor] = useState(
    () => readingPreference('answerlens-center-reading-cursor') === '1'
  );
  const [cursorInsetPercent, setCursorInsetPercent] = useState<number|null>(() => {
    const value = Number(readingPreference('answerlens-reading-cursor-inset'));
    return Number.isInteger(value) && value >= 10 && value <= 45 ? value : null;
  });
  function updateCursorInset(percent: number|null) {
    if (percent === null) localStorage.removeItem('answerlens-reading-cursor-inset');
    else localStorage.setItem('answerlens-reading-cursor-inset', String(percent));
    setCursorInsetPercent(percent ?? (Number(localReadingDefault('answerlens-reading-cursor-inset')) || null));
  }
  const [readingKeys, setReadingKeys] = useState(loadReadingKeys);
  const [readingKeyError, setReadingKeyError] = useState('');
  const [readingKeySaved, setReadingKeySaved] = useState(false);
  const [heatSettings,setHeatSettings]=useState(loadHeatSettings);
  const [heatSecondsDraft,setHeatSecondsDraft]=useState<string|null>(null);
  const heatSliderMinSeconds=2;
  const heatSliderScale=120-heatSliderMinSeconds;
  const heatSliderValue=heatSettings.seconds===null ? 1
    : 1-heatSliderScale/(heatSettings.seconds-heatSliderMinSeconds+heatSliderScale);
  const progressOff=heatSettings.automatic && heatSettings.seconds===null;
  const heat=useReadingEstimate(container,doc?.id,doc?.documentHash,heatSettings);
  const reading=useReading(doc,container,progress=>setDoc((old:any)=>old?{...old,progress}:old),readingKeys,
    centerReadingCursor,cursorInsetPercent === null ? 1/3 : cursorInsetPercent/100,heatSettings.automatic,heat.ratios,progressOff);
  function updateHeatSettings(patch:Partial<HeatSettings>) {
    const next={...heatSettings,...patch};
    saveHeatSettings(next);
    setHeatSettings(next);
  }
  function commitHeatSeconds(value:string) {
    const input=value.trim();
    const seconds=Number(input);
    if (input==='∞') updateHeatSettings({seconds:null});
    else if (/^\d+$/.test(input) && Number.isSafeInteger(seconds) && seconds>=2) {
      updateHeatSettings({seconds});
    }
    setHeatSecondsDraft(null);
  }
  function saveReadingKeys(keys: typeof defaultReadingKeys) {
    try {
      localStorage.setItem(readingKeysStorage, JSON.stringify(keys));
      setReadingKeys(keys);
      setReadingKeyError('');
      setReadingKeySaved(true);
      return true;
    } catch {
      setReadingKeySaved(false);
      setReadingKeyError(language === 'en' ? 'Could not save shortcuts in this browser.' : '无法在当前浏览器中保存快捷键。');
      return false;
    }
  }
  const readingKeyLabels = {
    advance: language === 'en' ? 'Mark read and advance' : '标记已读并进入下一段',
    previous: language === 'en' ? 'Previous block' : '返回上一段',
    toggle: language === 'en' ? 'Toggle read status' : '切换当前段已读状态',
    nextUnread: language === 'en' ? 'Next unread block' : '跳到下一未读段',
    markEarlier: language === 'en' ? 'Mark earlier blocks read' : '标记此前所有段落为已读',
    ask: language === 'en' ? 'Ask about the current block' : '对光标所在段落提问',
    notationSearch: language === 'en' ? 'Search notation table' : '搜索符号表',
    previousUnread: language === 'en' ? 'Previous unread block' : '跳到上一未读段',
    askDocument: language === 'en' ? 'Ask about the whole document' : '对整篇文档提问',
  };
  const sectionProgress = useMemo(() => new Map(sections.map(({heading, blockIds}) => {
    let read = 0;
    let total = 0;
    for (const id of blockIds) {
      const progress = reading.blockProgress?.get(id);
      if (!progress) continue;
      read += progress.read;
      total += progress.total;
    }
    const percent = total ? read / total * 100 : 0;
    const color = `color-mix(in srgb, var(--al-read) ${percent}%, var(--al-unread))`;
    return [heading.id, {read, total, percent, color}];
  })), [sections, reading.blockProgress]);
  useLayoutEffect(() => {
    if (!doc?.id || !doc.documentHash) return;
    const key = `answerlens-position:${doc.id}`;
    const documentHash = doc.documentHash;
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';

    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (!new URLSearchParams(location.search).has(chapterStartParam) &&
          saved?.documentHash === documentHash && Number.isFinite(saved.top) && saved.top >= 0) {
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
  const outlineMarkKey = 'answerlens-outline-marks:' + JSON.stringify([doc?.id, doc?.documentHash]);
  const [outlineMarks, setOutlineMarks] = useState<Record<string, string>>({});
  const [outlinePicker, setOutlinePicker] = useState<string | null>(null);
  const outlinePickerRow = useRef<HTMLDivElement>(null);
  const outlineSymbols = [
    {value:'❓', icon:'markQuestion', label:t("问号标记")},
    {value:'❕', icon:'markAttention', label:t("感叹号标记")},
    {value:'❌', icon:'markCross', label:t("叉号标记")},
  ] as const;
  useLayoutEffect(()=>{
    setOutlinePicker(null);
    try { setOutlineMarks(JSON.parse(localStorage.getItem(outlineMarkKey) ?? '{}') || {}); }
    catch { setOutlineMarks({}); }
  },[outlineMarkKey]);
  useEffect(()=>{
    if (!outlinePicker) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !outlinePickerRow.current?.contains(event.target)) setOutlinePicker(null);
    };
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[outlinePicker]);
  function updateOutlineMark(id: string, symbol?: string) {
    const next = {...outlineMarks};
    if (symbol) next[id] = symbol;
    else delete next[id];
    setOutlineMarks(next);
    try {
      if (Object.keys(next).length) localStorage.setItem(outlineMarkKey,JSON.stringify(next));
      else localStorage.removeItem(outlineMarkKey);
    } catch { /* Keep the mark available for this session. */ }
    outlinePickerRow.current?.querySelector<HTMLButtonElement>('.outline-mark-trigger')?.focus();
    setOutlinePicker(null);
  }

  const [foldedSections, setFoldedSections] = useState<Record<string, string[]>>({});
  const foldKey = JSON.stringify([doc?.id, doc?.documentHash]);
  const foldedHeadings = useMemo(() => new Set(foldedSections[foldKey]), [foldedSections, foldKey]);
  const foldedBlocks = useMemo(() => new Set(sections.flatMap(section =>
    foldedHeadings.has(section.heading.id) ? section.blockIds.slice(1) : [])), [sections, foldedHeadings]);
  useLayoutEffect(() => {
    const article = container.current?.querySelector('article[data-doc-text-root]');
    if (!article || !foldedBlocks.size) return;
    const apply = () => {
      for (const block of article.querySelectorAll<HTMLElement>('[data-block-id]')) {
        block.toggleAttribute('data-section-folded', foldedBlocks.has(block.dataset.blockId ?? ''));
      }
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(article, {childList:true, subtree:true});
    return () => {
      observer.disconnect();
      article.querySelectorAll('[data-section-folded]').forEach(block=>block.removeAttribute('data-section-folded'));
    };
  }, [foldedBlocks]);
  const [headingTargets, setHeadingTargets] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    setHeadingTargets(Array.from(container.current?.querySelectorAll<HTMLElement>('[data-block-type="heading"][data-block-id]') ?? []));
  }, [blocks]);
  useLayoutEffect(() => {
    for (const target of headingTargets) {
      const progress = sectionProgress.get(target.dataset.blockId ?? '');
      if (progress) target.style.setProperty('--al-section-color', progress.color);
    }
    return () => {
      for (const target of headingTargets) target.style.removeProperty('--al-section-color');
    };
  }, [headingTargets, sectionProgress]);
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
      const headerBottom = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0;
      const line = (headerBottom + window.innerHeight) / 2;
      main.style.setProperty('--section-action-y', line+'px');
      main.style.setProperty('--section-action-x', (main.getBoundingClientRect().left+5)+'px');
      for (const heading of headingTargets) {
        if (heading.closest('[data-section-folded]')) continue;
        if (heading.getBoundingClientRect().top > line) break;
        active = heading;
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
    observer.observe(main);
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
      setDoc((old:any)=>({...old,annotations:result.snapshot,replies:operation.op==='delete'?old.replies?.filter(r=>r.questionId!==operation.id):old.replies}));setSaveMessage('批注已保存到 OneDrive');setFailed(null);
    }catch(e:any){setSaveMessage('未保存 · '+e.message);setFailed({operation,onSuccess});return;}
    finally{setSaving(false);}
    onSuccess?.();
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
  function startSectionComment(section: typeof sections[number], target: HTMLElement, button: HTMLElement) {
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
    setComposerAnchor(anchorFromRect(button.getBoundingClientRect()));
    setComposer({
      id:crypto.randomUUID(), type:'COMMENT', blockId:section.heading.id,
      originalText:headingText || section.heading.content, startOffset:0,
      endOffset:(headingText || section.heading.content).length, createdA:Date.now(), sectionQuote,
    });
    prefillQuestion();
  }
  useEffect(() => {
    function onReaderAction(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      const key = readingKey(event, true);
      const isSearch = key === readingKeys.notationSearch;
      const askDocument = key === readingKeys.askDocument;
      if (!isSearch && !askDocument && key !== readingKeys.ask) return;
      const editable = (target: EventTarget | null) => target instanceof Element &&
        !!target.closest('input, textarea, select, [contenteditable], [role="textbox"], dialog, [role="dialog"]');
      const searchField = document.activeElement?.matches('.notation-search');
      if ((editable(event.target) || editable(document.activeElement)) &&
          !(isSearch && key === 'meta+f' && searchField)) return;
      if (isSearch) {
        if (!doc?.notation) return;
        event.preventDefault();
        setOutline(true);
        setNotationSearchRequested(true);
        return;
      }
      if (composer) {
        event.preventDefault();
        composerInput.current?.focus({preventScroll:true});
        return;
      }
      if (askDocument) {
        if (!doc || saving) return;
        event.preventDefault();
        if (activeReply) setReplyView('');
        if (sectionJump) setSectionView(null);
        if (pdfPreview) closePdf();
        dismissEquationPreview();
        startComment(true);
        return;
      }
      if (!reading.ready || saving || window.getSelection()?.isCollapsed === false) return;
      const block = container.current?.querySelector<HTMLElement>(
        'article[data-doc-text-root] [data-reading-current][data-block-id]:not([data-diagram-block])'
      );
      if (!block?.dataset.blockId) return;
      const {text:quote} = indexBlock(block);
      if (!quote.trim()) return;
      event.preventDefault();
      hostDraft?.cancel();
      setHostDraft(null);
      reading.clearSelection();
      setSaveMessage('');
      setComposerAnchor(anchorFromRect(block.getBoundingClientRect()));
      setComposer({
        id:crypto.randomUUID(),type:'COMMENT',blockId:block.dataset.blockId,
        originalText:quote,startOffset:0,endOffset:quote.length,createdA:Date.now(),
      });
      prefillQuestion();
    }
    window.addEventListener('keydown',onReaderAction);
    return ()=>window.removeEventListener('keydown',onReaderAction);
  });

  function saveComment(copy = false) {
    const question = text.trim();
    if (!question || !composer) return;
    const annotation = {...composer, text:question, copiedToChatGPT:composer.text === question && composer.copiedToChatGPT === true};
    void mutate({op:'upsert',annotation},()=>{
      if (!composerAnchor) setSelectedNote(annotation.id);
      dismissComposer();
      if (copy) void copyQuestions([annotation]);
    });
  }
  const [markerColor,setMarkerColor]=useState(()=>readingPreference('answerlens-marker-color') || '#edcc79');
  useLayoutEffect(()=>{
    const rgb=[1,3,5].map(i=>parseInt(markerColor.slice(i,i+2),16)/255)
      .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    const style=document.documentElement.style;
    style.setProperty('--al-marker',markerColor);
    style.setProperty('--al-marker-text',0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2]>0.179?'#000':'#fff');
  },[markerColor]);
  const [detailEnabled,setDetailEnabled]=useState(()=>readingPreference('answerlens-detail-enabled')==='true');
  const [detailLevel,setDetailLevel]=useState(()=>{
    const saved=Number(readingPreference('answerlens-detail-level') ?? standardDetailLevel);
    return Number.isInteger(saved) && saved>=0 && saved<5 ? saved : standardDetailLevel;
  });
  const detailKey='answerlens-detail-'+language+'-'+detailLevel;
  const [instructions,setInstructions]=useState<Record<string,string>>(()=>{
    try {return JSON.parse(readingPreference('answerlens-detail-instructions') || '{}') || {};} catch {return {};}
  });
  async function copyQuestions(questions = checkedNotes) {
    const detail=detailEnabled ? detailLevel : standardDetailLevel;
    setCopyMessage('正在整理疑问…');setCopyText('');
    const result=formatQuestions({annotations:questions}, doc?.markdown, blocks, doc?.id, detail, replyLanguage, language, detailEnabled ? instructions[detailKey] : undefined);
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
    await mutate({op:'mark-copied',ids:questions.map(note=>note.id)});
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
                if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                if (!saving && !event.repeat) saveComment(event.metaKey);
              }}/>
            {composerAnchor && saveMessage.startsWith("未保存") && <p role="alert">{t(saveMessage)}</p>}
            <div className="line"><button disabled={saving} onClick={dismissComposer}>{t("取消")}</button><button className="primary" onClick={()=>saveComment()} disabled={saving||!text.trim()}>{t(saving?'保存中…':'保存疑问')}</button><button type="button" onClick={()=>saveComment(true)} disabled={saving||!text.trim()}>{t("保存并复制疑问")} <kbd>⌘↵</kbd></button></div></div>;
  function jumpToHeading(id: string) {
    heat.interrupt();
    const scroll = () => container.current?.querySelector(`[data-block-id="${CSS.escape(id)}"]`)?.scrollIntoView({block:'start'});
    if (foldedBlocks.has(id)) {
      const ancestors = new Set(sections.filter(section=>section.heading.id !== id && section.blockIds.includes(id))
        .map(section=>section.heading.id));
      setFoldedSections(previous=>({...previous,[foldKey]:(previous[foldKey] ?? []).filter(heading=>!ancestors.has(heading))}));
      requestAnimationFrame(scroll);
    } else scroll();
  }

  function chapterDropZone(direction: 'previous'|'next', documentId: string, available: boolean, graphTitle?: string) {
    const inGraph = graphTitle !== undefined;
    const error = chapterDropError?.direction === direction && chapterDropError.documentId === documentId &&
      chapterDropError.inGraph === inGraph
      ? <p className="chapter-drop-error" role="alert">{t(chapterDropError.message)}</p> : null;
    if (!libraryChapterDrag || !available || libraryChapterDrag === documentId) return error;
    return <>
      <div className={'chapter-drop-zone chapter-drop-'+direction}
        onDragOver={event=>{
          if (!event.dataTransfer.types.includes(documentPreviewDragType)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect='copy';
        }}
        onDrop={event=>{
          const targetId=event.dataTransfer.getData(documentPreviewDragType);
          if (targetId !== libraryChapterDrag || draggedItem.current?.id !== targetId) return;
          event.preventDefault();
          endPreviewDrag();
          if (chapterLinkPending.current) return;
          chapterLinkPending.current=true;
          setChapterDropError(null);
          void api('/documents/'+encodeURIComponent(documentId)+'/library',{op:'sequence',direction,targetId})
            .then(updateLibrary)
            .catch(error=>setChapterDropError({direction,documentId,inGraph,message:(error as Error).message}))
            .finally(()=>{chapterLinkPending.current=false;});
        }}>
        {t(direction === 'previous' ? '拖到这里设为上一篇' : '拖到这里设为下一篇')}{graphTitle ? ' · '+graphTitle : ''}
      </div>
      {error}
    </>;
  }

  const nextTitle = nextDraft?.title ?? /^#{1,6}\s+(.+)$/m.exec(nextDraft?.markdown ?? '')?.[1]
    ?.replace(/^\*\*|\*\*$/g,'').slice(0,200) ?? '';
  return <div className="answerlens-shell" ref={shell} style={{'--al-reading-cursor':readingCursorColor || undefined} as React.CSSProperties}>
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
      <GlobalPromptMenu english={language==='en'}/>
      {doc && <PdfExport id={doc.id} title={doc.title} english={language==='en'}/>}
      <details className="settings" name="reader-header-menu" ref={settings}>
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
          <label>{language==='en'?'Customize reply detail':'自定义回答详细度'}
            <input className="detail-enabled" type="checkbox" checked={detailEnabled} onChange={e=>{
              setDetailEnabled(e.target.checked);localStorage.setItem('answerlens-detail-enabled',String(e.target.checked));
            }}/>
          </label>
          {detailEnabled && <div className="detail-settings">
            <strong>{t(answerDetailLevels[detailLevel].label)}</strong>
            <input type="range" min="0" max="4" step="1" value={detailLevel}
              style={{'--detail-progress':detailLevel / 4} as React.CSSProperties}
              aria-label={language==='en'?'Reply detail':'回答详细度'} aria-valuetext={t(answerDetailLevels[detailLevel].label)}
              onChange={e=>{setDetailLevel(e.target.valueAsNumber);localStorage.setItem('answerlens-detail-level',e.target.value);}}/>
            {detailLevel !== standardDetailLevel && <label>{language==='en'?'Prompt for this level':'此档提示词'}
              <textarea key={detailKey} rows={3} value={instructions[detailKey] ?? defaultDetailInstruction(detailLevel,language)}
                placeholder={defaultDetailInstruction(detailLevel,language)} onChange={e=>{
                  const next={...instructions,[detailKey]:e.target.value};
                  setInstructions(next);localStorage.setItem('answerlens-detail-instructions',JSON.stringify(next));
                }}/>
            </label>}
          </div>}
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
          <label>{language==='en'?'Highlight color':'普通高亮颜色'} <input type="color" aria-label={language==='en'?'Highlight color':'普通高亮颜色'}
            value={markerColor} onChange={e=>{setMarkerColor(e.target.value);localStorage.setItem('answerlens-marker-color',e.target.value);}}/></label>
          <h2 id="accent-title">{t("主题色")}</h2>
          <div className="accent-palettes" role="group" aria-labelledby="accent-title">
            {accentPalettes.map(palette=><button type="button" key={palette.id}
              aria-pressed={palette===accent} onClick={()=>{
                localStorage.setItem('answerlens-accent', palette.id);
                setAccentId(palette.id);
              }}>
              <span aria-hidden="true" style={{backgroundColor:palette[theme]}}/>{t(palette.label)}
            </button>)}
          </div>
          <details className="reading-shortcut-menu">
            <summary>{language === 'en' ? 'Reading shortcuts' : '阅读快捷键'}</summary>
            <p>{language === 'en' ? 'Focus a field and press a letter or digit, optionally with Shift.' : '选中输入框后按字母或数字，可搭配 Shift。'}</p>
            <label>
              <input type="checkbox" checked={centerReadingCursor} onChange={event=>{
                const checked = event.currentTarget.checked;
                localStorage.setItem('answerlens-center-reading-cursor', checked ? '1' : '0');
                setCenterReadingCursor(checked);
              }}/>
              {language === 'en' ? 'Follow reading cursor' : '跟随阅读光标'}
            </label>
            <div className="reading-cursor-position">
              <label>{language === 'en' ? 'Cursor return position' : '光标回落位置'}
                <input type="range" min={10} max={45} step={1} value={cursorInsetPercent ?? 33}
                  aria-valuetext={cursorInsetPercent === null ? '33⅓%' : cursorInsetPercent+'%'}
                  onChange={event=>updateCursorInset(Number(event.currentTarget.value))}/>
                <output>{cursorInsetPercent === null ? '33⅓%' : cursorInsetPercent+'%'}</output>
              </label>
              {cursorInsetPercent !== null && <button type="button" onClick={()=>updateCursorInset(null)}>
                {language === 'en' ? 'Reset position' : '恢复默认位置'}
              </button>}
            </div>
            <div className="reading-cursor-color">
              <label>{language === 'en' ? 'Reading cursor color' : '阅读光标颜色'} <input type="color"
                value={readingCursorColor || accent[theme]} onChange={event=>updateReadingCursorColor(event.currentTarget.value)}/></label>
              {readingCursorColor && <button type="button" onClick={()=>updateReadingCursorColor('')}>
                {t('跟随主题')}
              </button>}
            </div>
            <div className="reading-shortcuts">
              {(Object.keys(defaultReadingKeys) as (keyof typeof defaultReadingKeys)[]).map(action =>
                <label key={action}>
                  <input readOnly value={formatReadingKey(readingKeys[action])}
                    aria-label={readingKeyLabels[action]} onKeyDown={event=>{
                      if (event.repeat || ['Tab','Escape','Shift','Control','Alt','Meta'].includes(event.key)) return;
                      const key = readingKey(event.nativeEvent, action === 'notationSearch');
                      setReadingKeySaved(false);
                      if (!key) {
                        setReadingKeyError(language === 'en'
                          ? 'Use an English letter or digit, optionally with Shift.'
                          : '请切到英文输入，按字母或数字，可搭配 Shift。');
                        return;
                      }
                      event.preventDefault();
                      event.stopPropagation();
                      if (Object.entries(readingKeys).some(([name,binding])=>name !== action && binding === key)) {
                        setReadingKeyError(language === 'en' ? 'That shortcut is already assigned.' : '该快捷键已被占用。');
                        return;
                      }
                      if (saveReadingKeys({...readingKeys,[action]:key})) event.currentTarget.blur();
                    }}/>
                  {readingKeyLabels[action]}
                </label>
              )}
            </div>
            {readingKeyError && <p role="alert">{readingKeyError}</p>}
            {readingKeySaved && <p role="status">{language === 'en' ? 'Shortcuts saved. You can try the new shortcut now.' : '快捷键已保存，可以直接试按。'}</p>}
            <button type="button" onClick={()=>saveReadingKeys(defaultReadingKeys)}>
              {language === 'en' ? 'Reset reading shortcuts' : '恢复默认快捷键'}
            </button>
          </details>
          <div className="reading-heat-settings">
            <label>{language==='en'?'Reading mode':'阅读模式'}
              <select value={heatSettings.automatic?'automatic':'manual'}
                onChange={event=>updateHeatSettings({automatic:event.currentTarget.value==='automatic'})}>
                <option value="manual">{language==='en'?'Manual':'手动标注'}</option>
                <option value="automatic">{language==='en'?'Automatic (Beta)':'自动阅读（Beta）'}</option>
              </select>
            </label>
            {heatSettings.automatic && <>
              <label>{language==='en'?'Reading area top':'阅读区上边界'}
                <input type="range" min={0} max={Math.floor(heatSettings.bottom-10)} value={Math.round(heatSettings.top)}
                  onChange={event=>updateHeatSettings({top:Number(event.currentTarget.value)})}/>
                <output>{Math.round(heatSettings.top)}%</output>
              </label>
              <label>{language==='en'?'Reading area bottom':'阅读区下边界'}
                <input type="range" min={Math.ceil(heatSettings.top+10)} max={100} value={Math.round(heatSettings.bottom)}
                  onChange={event=>updateHeatSettings({bottom:Number(event.currentTarget.value)})}/>
                <output>{Math.round(heatSettings.bottom)}%</output>
              </label>
              <div className="reading-heat-time">
                <label>{language==='en'?'Time to read':'完全变色所需时间'}
                  <input type="range" min={0} max={1} step="any" value={heatSliderValue}
                    aria-valuetext={progressOff ? (language==='en'?'∞ · Progress off':'∞ · 关闭进度') : String(heatSettings.seconds)}
                    onChange={event=>{
                      const value=Number(event.currentTarget.value);
                      setHeatSecondsDraft(null);
                      updateHeatSettings({seconds:value>=1 ? null : Math.min(Number.MAX_SAFE_INTEGER,Math.round(heatSliderMinSeconds+heatSliderScale*value/(1-value)))});
                    }}/>
                </label>
                <input className="reading-heat-seconds" inputMode="numeric"
                  aria-label={language==='en'?'Time to read in seconds':'完全变色所需秒数'}
                  value={heatSecondsDraft ?? String(heatSettings.seconds ?? '∞')}
                  onChange={event=>setHeatSecondsDraft(event.currentTarget.value)}
                  onBlur={event=>commitHeatSeconds(event.currentTarget.value)}
                  onKeyDown={event=>{
                    if (event.key==='Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}/>
                <span>{progressOff ? (language==='en'?'Progress off':'进度已关闭') : (language==='en'?'s':'秒')}</span>
              </div>
            </>}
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
        {outline && <PanelResize panel="outline" label={t(library ? "调整阅读库宽度" : "调整回答目录宽度")} direction={1} resize={resizeOutline}/>}
        <div className="outline-heading">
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
          {outline && !library && doc && <button className="panel-action-button contents-fold" type="button"
            title={contentsLabel} aria-label={contentsLabel} aria-expanded={contentsOpen} aria-controls="contents-list"
            onClick={()=>{localStorage.setItem('answerlens-contents-open',String(!contentsOpen));setContentsOpen(!contentsOpen);}}>
            <PanelActionIcon action={contentsOpen?'collapse':'expand'}/></button>}
          {outline && <button type="button" ref={outline ? outlineControl : undefined}
                className="panel-action-button" title={t(library ? "收起阅读库" : "收起目录")}
                aria-label={t(library ? "收起阅读库" : "收起目录")} aria-expanded={true}
                onClick={toggleOutlineFromLeft}><PanelActionIcon action="collapse"/></button>}
        </div>
        <nav className={`library ${library ? 'reading-library' : 'answer-outline'}`}
          aria-label={t(library ? "阅读库" : "目录")} inert={!outline}>

          <div className="outline-scroll" id="contents-list" hidden={!library && !contentsOpen} ref={outlineScroll}>

            {library ? <LibraryList t={t} documents={documents} folders={folders} currentId={currentId} currentReadPercent={reading.blockProgress?.size ? reading.readPercent : undefined} onChange={updateLibrary}
              onPreviewDrag={(event,id)=>{
                startPreviewDrag(event,documentPreviewDragType,id);
                setLibraryChapterDrag(id);
                setChapterDropError(null);
              }} onPreviewDragEnd={endPreviewDrag}/> : sections.map(({heading})=>{
          const title = heading.content.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*|__|`/g,'');
          const {read, total, percent, color} = sectionProgress.get(heading.id)!;
          const displayPercent = read === total && total ? 100 : Math.min(99, Math.round(percent));
          const mark = outlineSymbols.find(symbol=>symbol.value===outlineMarks[heading.id]);
          const pickerOpen = outlinePicker === heading.id;
          const markLabel = t(mark ? "更换目录标记" : "添加目录标记") + " · " + title + (mark ? " · " + mark.label : "");
          return <div key={heading.id} className="outline-mark-row" ref={pickerOpen ? outlinePickerRow : undefined}
            onKeyDown={event=>{
              if (event.key !== 'Escape' || !pickerOpen) return;
              event.stopPropagation();
              outlinePickerRow.current?.querySelector<HTMLButtonElement>('.outline-mark-trigger')?.focus();
              setOutlinePicker(null);
            }}>
            <button draggable onDragStart={event=>startPreviewDrag(event,sectionDragType,heading.id)}
                onDragEnd={endPreviewDrag} className="left-panel-item" aria-current={currentHeading === heading.id ? "location" : undefined} title={progressOff ? undefined : `${t("已读")} ${displayPercent}%`} style={{
              '--al-section-color': color,
              color: 'var(--al-section-color)',
              paddingInlineStart: 10 + Math.max(0, (heading.level || 1) - (sections[0].heading.level || 1)) * 10} as React.CSSProperties}
              onClick={()=>jumpToHeading(heading.id)}>{title}</button>
            <button type="button" className="outline-mark-trigger" data-marked={!!mark}
              aria-label={markLabel} title={markLabel} aria-expanded={pickerOpen}
              onClick={()=>setOutlinePicker(pickerOpen ? null : heading.id)}>{mark ? <PanelActionIcon action={mark.icon}/> : '＋'}</button>
            {pickerOpen && <div className="outline-mark-options" role="group" aria-label={t("目录标记")}>
              {outlineSymbols.map(symbol=><button key={symbol.value} type="button" aria-label={symbol.label} title={symbol.label} aria-pressed={mark===symbol}
                onClick={()=>updateOutlineMark(heading.id,symbol.value)}><PanelActionIcon action={symbol.icon}/></button>)}
              {mark && <button type="button" aria-label={t("清除目录标记")} title={t("清除目录标记")}
                onClick={()=>updateOutlineMark(heading.id)}>×</button>}
            </div>}
          </div>

        })}</div>
          {doc && <RelationshipGraph fill={!library && !contentsOpen} notation={doc.notation} key={doc.id} id={doc.id} english={language==='en'} revision={doc.replies} library={documents}
            searchShortcut={formatReadingKey(readingKeys.notationSearch)} searchRequested={notationSearchRequested}
            onSearchFocused={()=>setNotationSearchRequested(false)}
            footer={doc.sequence && !doc.ancestors?.length && !doc.sequence.next ? addNextChapterButton : undefined}
            renderChapterDrop={(id,direction,available,title)=>chapterDropZone(direction,id,available,title)}
            onPreviewDrag={(event,id)=>startPreviewDrag(event,documentPreviewDragType,id)} onPreviewDragEnd={endPreviewDrag}/>}
        </nav>
      </div>
      {<>
        <main className="answer-document" ref={container} data-reading-progress-off={progressOff || undefined} data-reading-mode={heatSettings.automatic ? 'automatic' : undefined} data-question-hover={hoveredQuestion ? '' : undefined}
          onPointerOver={event=>{
            if (event.pointerType==='touch' || event.buttons) return;
            const id=findHoveredQuestion(event.target);
            if (id) {
              const {clientX:x,clientY:y}=event;
              setQuestionHover(previous=>previous?.id===id ? previous : {id,x,y});
            }
          }}
          onPointerOut={event=>{
            if (questionHover && findHoveredQuestion(event.relatedTarget)!==questionHover.id) setQuestionHover(null);
          }}
          onPointerLeave={()=>setQuestionHover(null)}
          onDragOver={event=>{
            const item = draggedItem.current;
            if (event.defaultPrevented || !item ||
                (item.type !== documentPreviewDragType && item.type !== sectionDragType) ||
                !event.dataTransfer.types.includes(item.type)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect='copy';
          }}
          onDrop={event=>{
            const item = draggedItem.current;
            if (event.defaultPrevented || !item ||
                (item.type !== documentPreviewDragType && item.type !== sectionDragType) ||
                event.dataTransfer.getData(item.type) !== item.id) return;
            event.preventDefault();
            endPreviewDrag();
            if (item.type === sectionDragType) jumpToHeading(item.id);
            else if (item.id !== doc?.id) openMiddleDocument(item.id);
          }}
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
          if (insideBlock && window.getSelection()?.isCollapsed === false) return;
          if (event.button === 0 && event.detail === 1 && insideBlock &&
              !target.closest('.annotation-exclude, [data-diagram-control], [contenteditable]')) {
            reading.selectBlock(insideBlock);
          }
          hostDraft?.cancel();
          setHostDraft(null);
          reading.clearSelection();
        }}>
          {doc && chapterDropZone('previous',doc.id,!doc.ancestors?.length && !doc.sequence?.previous)}
          {doc?.sequence?.previous && !doc.ancestors?.length && <nav className="chapter-previous" aria-label={t('上一篇')}>
            <a href={'/reader/'+encodeURIComponent(doc.sequence.previous.id)}>{t('上一篇')} · {doc.sequence.previous.title}</a>
          </nav>}
          {doc ? <Viewer ref={viewer} blocks={blocks} markdown={doc.markdown} annotations={notes}
          onAddAnnotation={annotation=>mutate({op:'upsert',annotation})} onSelectAnnotation={selectQuestionFromBody} selectedAnnotationId={selectedNote}
          mode="selection" inputMethod="drag" clickAWord={false} taterMode={false} maxWidth={880} allowImages={false}
          quickLabels={false} disableCodePathValidation onHostDraft={onDraft} onDeleteAnnotation={id=>mutate({op:'delete',id})}
          onEditAnnotation={(id,updates)=>{const old=notes.find(n=>n.id===id);if(old)mutate({op:'upsert',annotation:{...old,...updates}});}}/> : <div className="loading">{t("正在打开回答…")}</div>}
          {doc?.diagrams?.length>0 && <DiagramRepairs doc={doc} root={container} english={language==='en'}/>}
          {doc?.sequence && !doc.ancestors?.length && <footer className="chapter-navigation">
            {chapterDropZone('next',doc.id,!doc.sequence?.next)}
            <nav aria-label={t('前后篇')}>
              {doc.sequence.next ? <a href={'/reader/'+encodeURIComponent(doc.sequence.next.id)}>
                {t('下一篇')} · {doc.sequence.next.title}
              </a> : !nextDraft && addNextChapterButton}
            </nav>
            {nextDraft && !doc.sequence.next && <form className="composer" onSubmit={event=>void addNextChapter(event,nextTitle.trim())}>
              <textarea ref={nextChapterInput} autoFocus aria-label={t('粘贴 Markdown 回答')} placeholder={t('在这里粘贴回答…')}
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
            <ReadingTip key={doc.id} english={language==='en'} keys={readingKeys}/>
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
              dismissEquationPreview();
              void showPdf({id:crypto.randomUUID(),name:files[0].name,blob:files[0]},request,true);
              return;
            }
            if (!item || event.dataTransfer.getData(item.type) !== item.id) return;
            event.preventDefault();
            if (item.type === parentDragType && doc?.ancestors?.some((ancestor: {id:string})=>ancestor.id === item.id)) {
              if (pdfPreview) closePdf();
              else ++pdfRequest.current;
              dismissEquationPreview();
              void openDocumentPreview(item.id,'parent');
            } else if (item.type === documentPreviewDragType) {
              void openDocumentPreview(item.id,'library');
            } else if (item.type === sectionDragType && sections.some(({heading})=>heading.id === item.id)) {
              if (pdfPreview) closePdf();
              else ++pdfRequest.current;
              dismissEquationPreview();
              setSectionView(item.id);
            }
          }}>
          <PanelResize panel="notes" label={t("调整疑问栏宽度")} direction={-1} resize={resizeNotes}/>
          {previewError && <p role="alert">{t(previewError)}</p>}
          <div className="notes-overview" hidden={!!activeReply || !!sectionJump || !!pdfPreview}>
          {!progressOff && <div className="progress-card">
          <div className="progress-hover">
            <progress className="reading-progress" tabIndex={0} aria-label={t("阅读进度")} aria-describedby="reading-progress-tooltip" value={reading.percent} max={100}/>
            <div className="progress-tooltip" id="reading-progress-tooltip" role="tooltip">
              <div className="legend">
                <span className="legend-read"><i/>{heatSettings.automatic ? (language==='en'?'Estimated read':'估计已读') : t("已读")} {reading.percent}%</span>
                <span><i/>{t("未读")} {100-reading.percent}%</span>
              </div>
            </div>
          </div>
          {reading.status && <div className="save-status" role="status">{t(reading.status)}</div>}
          {reading.status.includes('未保存')&&<QuestionAction icon="retry" label={t("重试保存")} onClick={reading.retry}/>}</div>}
          <div className="notes-title"><h2>{t("我的疑问")} <small>{notes.filter(n=>(n as any).resolved).length}/{notes.length} {t("已解决")}</small></h2><div className="header-actions"><QuestionAction icon="ask" label={t("＋ 整体疑问")} onClick={()=>startComment(true)}/>
          <QuestionAction icon="import" label={t("导入回复")} aria-expanded={importReplies} disabled={!copyableQuestions.length} onClick={()=>setImportReplies(!importReplies)}/></div></div>
          {importReplies && doc && <ReplyImport t={t} doc={doc} documents={documents} questions={copyableQuestions}
            onSaved={replies=>setDoc((old:any)=>({...old,replies}))} onClose={()=>setImportReplies(false)}/>}
          {!composerAnchor && questionComposer}
          {copyableQuestions.length > 0 && <div className="line question-selection">
            <small aria-live="polite">{language === "en" ? `${checkedNotes.length} selected` : `已选 ${checkedNotes.length} 条`}</small>
            <QuestionAction icon="selectAll" label={t("全选")} disabled={checkedNotes.length === copyableQuestions.length} onClick={()=>chooseQuestions(copyableQuestions.map(note=>note.id))}/>
            <QuestionAction icon="clear" label={t("清空")} disabled={!checkedNotes.length} onClick={()=>chooseQuestions([])}/>
            <QuestionAction icon="prompt" label={t("生成并复制 ChatGPT 提示词")} className="primary copy-button" disabled={saving || !checkedNotes.length}
              onClick={()=>void copyQuestions()}/>
          </div>}
          <div className="notes-list" ref={notesList}>{notes.map(note=>{
            const resolved=Boolean((note as any).resolved);
            const collapsed=resolved && !expandedResolved.has(note.id);
            return <article key={note.id} className={'note-card'+(selectedNote===note.id?' selected':'')} onClick={()=>{
              setSelectedNote(note.id);
              if (!collapsed && copyableQuestions.includes(note) && !checkedQuestions.has(note.id)) {
                chooseQuestions([...checkedQuestions,note.id]);
              }
            }} onDoubleClick={event=>{
              if (event.target instanceof Element && event.target.closest('button, a, input, label, textarea, .reply-import')) return;
              const reply = replies.findLast(item => item.questionId === note.id);
              if (reply) {
                openReply(reply);
                jumpToQuestion(note);
              }
            }}>
            {resolved && <Tooltip content={language==='en'?(collapsed?'Expand question':'Collapse question'):(collapsed?'展开疑问':'收起疑问')}><button className="resolved-summary" aria-expanded={!collapsed} onClick={e=>{e.stopPropagation();showResolved(note.id,collapsed);}}>
              <span aria-label={t("已解决")}>✓</span><span className="resolved-title">{note.text.split(/\r?\n/)[0] || t("已解决")}</span><span aria-hidden="true">{collapsed?'▸':'▾'}</span>
            </button></Tooltip>}
            {!collapsed && <>            <div className="note-context">
              <QuestionQuote markdown={quoteFor(note)}/>
              <p>{note.text}</p>
            </div>
            {replies.filter(reply=>reply.questionId===note.id).map(reply=>{
              const readingId=reply.childDocumentId || reply.sourceId;
              return <div key={reply.id} className="linked-reply-row">
              {readingId && <Tooltip content={t("在中间栏打开回复")}>
                <a className="open-reply-reading" href={'/reader/'+encodeURIComponent(readingId)}
                  aria-label={[t("在中间栏打开回复"),reply.title].filter(Boolean).join(' · ')}
                  onClick={event=>event.stopPropagation()}><PanelActionIcon action="openReading"/></a>
              </Tooltip>}
              <QuestionAction icon="reply" label={[t("查看回复"),reply.title].filter(Boolean).join(" · ")} className="linked-reply" data-reply-id={reply.id} onClick={event=>{
                event.stopPropagation();
                openReply(reply,event.currentTarget);
                jumpToQuestion(note);
              }}/>
              {reply.title && <span>{reply.title}</span>}
              </div>;
            })}
            {doc && replyTarget?.documentId === doc.id && replyTarget.questionId === note.id && <div
              onClick={event=>event.stopPropagation()}>
              <ReplyImport key={doc.id + ':' + note.id} t={t} doc={doc} documents={documents} questions={copyableQuestions}
                questionId={note.id} onSaved={replies=>setDoc((old:any)=>old?.id===doc.id ? {...old,replies} : old)}
                onClose={()=>setReplyTarget(current=>current?.documentId===doc.id && current.questionId===note.id ? null : current)}/>
            </div>}
            <div className="note-actions">
              {doc && copyableQuestions.includes(note) && <QuestionAction icon="ask" label={t("添加回答")}
                aria-expanded={replyTarget?.documentId === doc.id && replyTarget.questionId === note.id}
                onClick={event=>{event.stopPropagation();setReplyTarget({documentId:doc.id,questionId:note.id});}}/>}
            {copyableQuestions.includes(note) && <label className="question-check" onClick={event=>event.stopPropagation()}>
              <Tooltip content={t("纳入提问")}><input type="checkbox" aria-label={t("选择疑问") + ": " + note.text} checked={checkedQuestions.has(note.id)}
                onChange={event=>chooseQuestions(event.target.checked ? [...checkedQuestions, note.id] : [...checkedQuestions].filter(id=>id!==note.id))}/></Tooltip>
            </label>}
              <QuestionAction icon={resolved?"retry":"resolve"} label={t(resolved?"重新打开":"标为已解决")} disabled={saving} onClick={e=>{e.stopPropagation();mutate({op:"upsert",annotation:{...note,resolved:!resolved}},()=>showResolved(note.id,false));}}/>
              <QuestionAction icon="edit" label={t("编辑")} onClick={e=>{e.stopPropagation();setComposerAnchor(null);setComposer(note);setText(note.text||'');}}/>
              <QuestionAction icon="delete" label={t("删除")} disabled={saving} onClick={e=>{e.stopPropagation();mutate({op:'delete',id:note.id},()=>{viewer.current?.removeHighlight(note.id);chooseQuestions([...checkedQuestions].filter(id=>id!==note.id));});}}/></div></>}</article>})}
            {!notes.length&&!composer&&<p className="empty-notes">{t("选中不懂的文字，点“添加疑问”。批注和阅读进度会自动保存在 OneDrive。")}</p>}</div>
          <div className="copy-panel"><div className="save-status" role="status">{t(saveMessage)}</div>
            {failed&&<QuestionAction icon="retry" label={t("重试保存批注")} onClick={()=>mutate(failed.operation,failed.onSuccess)}/>}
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
              <PreviewMarkdown markdown={activeReply.body}/>
              {replySource?.documentHash && !!replySource.diagrams?.length &&
                <DiagramRepairs doc={{...replySource,documentHash:replySource.documentHash}} root={replyScroll} english={language==='en'}/>}
              <div className="linked-reply-actions">
                {activeReply.sourceId && <a href={'/reader/'+encodeURIComponent(activeReply.sourceId)}>{t("打开完整回复")}</a>}
                <button type="button" className="panel-action-button" title={t("收起回复")} aria-label={t("收起回复")} onClick={()=>setReplyView('')}><PanelActionIcon action="close"/></button>
              </div>
            </div>
          </section>}
          {sectionJump && doc && <ReadingPane title={(sectionJump.source ?? doc).title} titleId="section-reader-title"
            english={language==='en'} close={()=>setSectionView(null)} hidden={!!pdfPreview} source={sectionJump.source ?? doc} scrollRef={sectionScroll}>
            <div ref={sectionEnd} aria-hidden="true"/>
          </ReadingPane>}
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
        {doc && <EquationReader key={doc.id+":"+equationGeneration} main={doc} section={sectionJump ? sectionJump.source ?? doc : undefined} english={language==='en'}
            reply={replySource} capture={equationCapture}
            initialPreview={paneTransfer ? (equationGeneration === 0 && paneTransfer.kind === 'equation' ? paneTransfer.preview : null) : undefined}
            onRestoreFailure={()=>setPreviewError('无法恢复右栏预览')}/>}
        </aside>
      </>}
    </div>}
    {headingTargets.map(target=>{
      const section = sections.find(item=>item.heading.id===target.dataset.blockId);
      if (!section || section.blockIds.length < 2) return null;
      const id = section.heading.id;
      const folded = foldedHeadings.has(id);
      const label = t(folded ? "展开章节" : "折叠章节") + " · " + section.heading.content;
      return createPortal(<button className="section-fold annotation-exclude" type="button"
        data-pinpoint-ignore="" data-print-hide="" aria-label={label} aria-expanded={!folded} title={label}
        onClick={event=>{
          event.stopPropagation();
          heat.interrupt();
          setFoldedSections(previous=>{
            const ids = new Set(previous[foldKey]);
            if (ids.has(id)) ids.delete(id);
            else ids.add(id);
            return {...previous,[foldKey]:[...ids]};
          });
        }}><PanelActionIcon action={folded ? "expand" : "collapse"}/></button>,target,id);
    })}
    {headingTargets.filter(target=>target.dataset.blockId===currentHeading && container.current).map(target=>{
      const id = target.dataset.blockId!;
      const section = sections.find(({heading})=>heading.id===id);
      if (!section) return null;
      const {heading} = section;
      const {read, total} = sectionProgress.get(id)!;
      const parent=sections.find(item=>item.heading.id===section.parentId);
      const parentProgress=parent && sectionProgress.get(parent.heading.id);
      const parentLabel=parent && (language==='en'?'Mark parent section as read: ':'将上一级整节标为已读：')+parent.heading.content;
      const actions = read === 0 ? [true] : read === total ? [false] : [true,false];
      return createPortal(<span className="heading-actions annotation-exclude" data-pinpoint-ignore="" data-print-hide="">
        <button type="button" className="heading-question"
          aria-label={`${t("对本节添加疑问")}: ${heading.content}`}
          onPointerDown={event=>event.preventDefault()}
          onClick={event=>{event.stopPropagation();startSectionComment(section,target,event.currentTarget);}}>?</button>
        {!heatSettings.automatic && actions.map(isRead=>{
          const label = t(isRead ? "标记本节全部已读" : "将本节改回未读");
          return <button key={String(isRead)} type="button" className={isRead ? "heading-read" : "heading-unread"}
            disabled={!reading.ready} aria-label={`${label}: ${heading.content}`}
            onPointerDown={event=>event.preventDefault()}
            onClick={event=>{event.stopPropagation(); markSection(id,isRead);}}><ReadingActionIcon isRead={isRead}/></button>;
        })}
        {!heatSettings.automatic && parent && parentProgress && <button className="heading-parent-read" type="button" aria-label={parentLabel}
          disabled={!reading.ready || parentProgress.read===parentProgress.total}
          onPointerDown={event=>event.preventDefault()} onClick={event=>{event.stopPropagation();markSection(parent.heading.id,true);}}>
          <svg aria-hidden="true" width="17" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m1 9 3 3L13 3m-5 7 2 2 9-9"/></svg>
        </button>}
      </span>, container.current!, id);
    })}
    {questionHover && hoveredQuestion && createPortal(<div role="tooltip" className="body-question-tooltip"
      style={{
        left:Math.max(8,Math.min(questionHover.x,window.innerWidth-Math.min(320,window.innerWidth-16)-8)),
        ...(questionHover.y > window.innerHeight/2
          ? {bottom:window.innerHeight-questionHover.y+12}
          : {top:questionHover.y+12}),
      }}>{hoveredQuestion}</div>,document.body)}
    {composerAnchor && questionComposer}
    {currentId&&reading.selected&&!composerAnchor&&<div ref={selectionToolbar} className="reading-toolbar" role="toolbar" aria-label={t("选区操作")} onPointerDown={e=>e.preventDefault()}>
      <span>{t("已保留选区")}</span>{!heatSettings.automatic && <><button type="button" title={t("标记已读")} aria-label={t("标记已读")} onClick={()=>{reading.mark(true);hostDraft?.cancel();}}><ReadingActionIcon isRead={true}/></button>
      <button type="button" title={t("改回未读")} aria-label={t("改回未读")} onClick={()=>{reading.mark(false);hostDraft?.cancel();}}><ReadingActionIcon isRead={false}/></button></>}<button type="button" title={t("添加疑问")} aria-label={t("添加疑问")} onClick={()=>startComment()}>?</button>
      <button type="button" title={language==='en'?'Toggle highlight':'添加或移除高亮'} aria-label={language==='en'?'Toggle highlight':'添加或移除高亮'}
        onClick={()=>{reading.toggleMarker();hostDraft?.cancel();}}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m5 14 9-10 5 5-9 10-5-5Zm1 2-3 5 5-2"/><path stroke={markerColor} strokeWidth="3" d="M12 21h9"/></svg></button></div>}
  </div>;
}

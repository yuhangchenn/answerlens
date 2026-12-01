import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {Translate} from './i18n';

export type PdfFile = {id:string; name:string; blob:Blob};
export type OpenPdf = PdfFile & {pdf:PDFDocumentProxy; destroy:()=>Promise<void>};

export async function pdfStorage<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore)=>IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve,reject)=>{
    const open = indexedDB.open('answerlens-pdf',1);
    open.onupgradeneeded = ()=>open.result.createObjectStore('previews');
    open.onsuccess = ()=>resolve(open.result);
    open.onerror = ()=>reject(open.error);
  });
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx = db.transaction('previews',mode);
      const request = work(tx.objectStore('previews'));
      tx.oncomplete = ()=>resolve(request.result);
      tx.onabort = ()=>reject(tx.error);
      tx.onerror = ()=>reject(tx.error);
    });
  } finally {db.close();}
}

export async function openPdf(file:PdfFile): Promise<OpenPdf> {
  // Load the renderer only when opening a PDF. The worker and font data ship inside the app.
  const {loadPdf} = await import('./pdfRenderer');
  return {...file,...await loadPdf(file.blob)};
}

function PdfPage({pdf, number, ratio, t}: {pdf:PDFDocumentProxy; number:number; ratio:number; t:Translate}) {
  const slot = useRef<HTMLDivElement>(null);
  const [visible,setVisible] = useState(false);
  const [width,setWidth] = useState(0);
  const [error,setError] = useState(false);
  useEffect(()=>{
    const node = slot.current!;
    const visibility = new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting), {
      root:node.closest('.pdf-pane-scroll'),rootMargin:'100% 0px',
    });
    const resize = new ResizeObserver(([entry])=>setWidth(Math.floor(entry.contentRect.width)));
    visibility.observe(node);
    resize.observe(node);
    return ()=>{visibility.disconnect();resize.disconnect();};
  },[]);
  const pageLabel = t('PDF 页')+' '+number;
  useEffect(()=>{
    if (!visible || !width) return;
    const node = slot.current!;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', pageLabel);
    let cancelled = false;
    let task: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    setError(false);
    void pdf.getPage(number).then(async page=>{
      if (cancelled) return;
      const scale = width / page.getViewport({scale:1}).width;
      const viewport = page.getViewport({scale:scale * Math.min(devicePixelRatio || 1,2)});
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      task = page.render({canvas,viewport});
      await task.promise;
      if (!cancelled) node.append(canvas);
    }).catch(()=>{if (!cancelled) setError(true);});
    return ()=>{cancelled=true;task?.cancel();canvas.remove();canvas.width=0;canvas.height=0;};
  },[pdf,number,visible,width,pageLabel]);
  return <div ref={slot} className="pdf-page" data-page={number} style={{aspectRatio:ratio}}>
    {error && <p role="status">{t('无法显示此 PDF 页')}</p>}
  </div>;
}

export function PdfPages({file, positionKey, t}: {file:OpenPdf;positionKey:string;t:Translate}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [ratios,setRatios] = useState<number[]>([]);
  useEffect(()=>{
    let cancelled = false;
    void (async()=>{
      const sizes:number[] = [];
      for (let n=1;n<=file.pdf.numPages && !cancelled;n++) {
        const page = await file.pdf.getPage(n);
        const {width,height} = page.getViewport({scale:1});
        sizes.push(width / height);
      }
      if (!cancelled) setRatios(sizes);
    })().catch(()=>{if (!cancelled) setRatios(Array(file.pdf.numPages).fill(0.707));});
    return ()=>{cancelled=true;};
  },[file]);
  useLayoutEffect(()=>{
    const box = scroll.current;
    if (!box || !ratios.length) return;
    const pages = Array.from(box.querySelectorAll<HTMLElement>('.pdf-page'));
    const topOf = (page: HTMLElement)=>page.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    let position:{id:string;page:number;fraction:number}|null = null;
    try {position=JSON.parse(localStorage.getItem(positionKey) ?? 'null');} catch {}
    if (position?.id === file.id && pages[position.page-1]) {
      const page = pages[position.page-1];
      box.scrollTop = topOf(page) + page.offsetHeight * position.fraction;
    }
    let frame = 0;
    function save() {
      frame = 0;
      const page = pages.find(page=>topOf(page)+page.offsetHeight > box!.scrollTop) ?? pages.at(-1)!;
      const fraction = Math.max(0,Math.min(1,(box!.scrollTop-topOf(page))/Math.max(1,page.offsetHeight)));
      try {localStorage.setItem(positionKey,JSON.stringify({id:file.id,page:Number(page.dataset.page),fraction}));} catch {}
    }
    function schedule(){if (!frame) frame=requestAnimationFrame(save);}
    box.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('pagehide',save);
    return ()=>{cancelAnimationFrame(frame);box.removeEventListener('scroll',schedule);window.removeEventListener('pagehide',save);};
  },[ratios,file.id,positionKey]);
  return <div ref={scroll} className="reply-reader-scroll pdf-pane-scroll" tabIndex={0} aria-label={file.name}>
    {!ratios.length && <p role="status">{t('正在打开 PDF…')}</p>}
    {ratios.map((ratio,index)=><PdfPage key={index} pdf={file.pdf} number={index+1} ratio={ratio} t={t}/>)}
  </div>;
}

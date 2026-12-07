import {readingPreference} from './preferences';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {RefObject} from 'react';
import {eligibleBlocks} from './reading.js';

export type HeatSettings = {automatic:boolean;top:number;bottom:number;seconds:number|null};
const initial:HeatSettings = {automatic:false, top:100/3, bottom:200/3, seconds:12};
const settingsKey = 'answerlens-reading-heat-settings';

export function loadHeatSettings():HeatSettings {
  try {
    const value=JSON.parse(readingPreference(settingsKey) ?? 'null');
    if (value && typeof value.automatic==='boolean' && Number.isFinite(value.top) &&
        Number.isFinite(value.bottom) && value.top>=0 && value.bottom<=100 &&
        value.bottom-value.top>=10 && (value.seconds===null ||
        (Number.isSafeInteger(value.seconds) && value.seconds>=2))) return value;
  } catch {}
  return initial;
}

export function saveHeatSettings(value:HeatSettings) {
  try { localStorage.setItem(settingsKey,JSON.stringify(value)); } catch {}
}

export function isHeatBlock(block:HTMLElement) {
  return block.matches('p,h1,h2,h3,h4,h5,h6,li,[data-rich-list-kind],table,.math-block,[data-block-type="math"]') ||
    block.querySelector(':scope > div > table') !== null;
}

function loadElapsed(key:string) {
  const elapsed=new Map<string,number>();
  try {
    const stored=JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const [id,ms] of Object.entries(stored ?? {})) {
      if (typeof ms==='number' && Number.isFinite(ms) && ms>0) elapsed.set(id,ms);
    }
  } catch {}
  return elapsed;
}

export function useReadingEstimate(
  root:RefObject<HTMLElement|null>, documentId:string|undefined,
  documentHash:string|undefined, settings:HeatSettings,
) {
  const key=documentId && documentHash ? 'answerlens-reading-heat:'+JSON.stringify([documentId,documentHash]) : '';
  const [snapshot,setSnapshot]=useState<{key:string;elapsed:Map<string,number>}>();
  const latest=useRef(settings);
  latest.current=settings;
  const interruptRef=useRef(()=>{});
  const active=settings.automatic && settings.seconds!==null;

  useEffect(()=>{
    if (!key || !active) return;
    const elapsed=loadElapsed(key);
    setSnapshot({key,elapsed:new Map(elapsed)});
    let previous=performance.now();
    let lastAction=previous;
    let stableSince=previous;
    let dirty=false;
    let lastSave=previous;
    function interrupt(){stableSince=performance.now();}
    function interact(){lastAction=performance.now();}
    interruptRef.current=interrupt;
    function save() {
      if (!dirty) return;
      const merged=loadElapsed(key);
      for (const [id,ms] of elapsed) merged.set(id,Math.max(ms,merged.get(id) ?? 0));
      try {localStorage.setItem(key,JSON.stringify(Object.fromEntries(merged)));} catch {}
      dirty=false;
    }

    const timer=window.setInterval(()=>{
      const now=performance.now();
      const delta=now-previous;
      previous=now;
      if (!document.hasFocus() || document.visibilityState!=='visible' ||
          document.activeElement?.matches('input, textarea, select, [contenteditable]') ||
          delta>750 || now-lastAction>=45_000) {
        interrupt();
        save();
        return;
      }
      if (now-stableSince<400) return;
      const article=root.current?.querySelector('article[data-doc-text-root]');
      if (!article) return;
      const viewport=Math.max(0,document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0);
      const height=Math.max(0,window.innerHeight-viewport);
      const top=viewport+height*latest.current.top/100;
      const bottom=viewport+height*latest.current.bottom/100;
      let changed=false;
      for (const block of eligibleBlocks(article) as HTMLElement[]) {
        if (!isHeatBlock(block)) continue;
        const rect=block.getBoundingClientRect();
        const overlap=Math.min(rect.bottom,bottom)-Math.max(rect.top,top);
        const id=block.dataset.blockId!;
        const before=elapsed.get(id) ?? 0;
        if (overlap<=0 || rect.height<=0) continue;
        elapsed.set(id,before+delta*overlap/rect.height);
        changed=true;
      }
      if (changed) {
        dirty=true;
        setSnapshot({key,elapsed:new Map(elapsed)});
      }
      if (now-lastSave>=1000) {
        save();
        lastSave=now;
      }
    },250);

    const interruptions=['scroll','resize','blur','focus'] as const;
    const interactions=['wheel','touchstart','pointerdown','keydown'] as const;
    for (const name of interruptions) window.addEventListener(name,interrupt,{passive:true});
    for (const name of interactions) window.addEventListener(name,interact,{passive:true});
    document.addEventListener('visibilitychange',interrupt);
    window.addEventListener('pagehide',save);
    return ()=>{
      window.clearInterval(timer);
      save();
      for (const name of interruptions) window.removeEventListener(name,interrupt);
      for (const name of interactions) window.removeEventListener(name,interact);
      document.removeEventListener('visibilitychange',interrupt);
      window.removeEventListener('pagehide',save);
      interruptRef.current=()=>{};
    };
  },[key,root,active]);

  const ratios=useMemo(()=>{
    const seconds=settings.seconds;
    return new Map(active && seconds!==null && snapshot?.key===key
      ? [...snapshot.elapsed].map(([id,ms])=>[id,Math.min(1,ms/(seconds*1000))] as const)
      : []);
  },[key,active,settings.seconds,snapshot]);
  return {ratios,interrupt:()=>interruptRef.current()};
}

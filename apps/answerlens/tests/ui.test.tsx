import {translate} from '../src/i18n';
import {afterEach,expect,spyOn,test} from 'bun:test';
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {updateRanges} from '../server/store';

const hasDom=typeof document!=='undefined';let root:Root|null=null,host:HTMLElement|null=null;
const originalFetch=globalThis.fetch;
afterEach(async()=>{if(root){await act(async()=>root!.unmount());root=null;}host?.remove();host=null;globalThis.fetch=originalFetch;});

test.skipIf(!hasDom)('native AnswerLens renders KaTeX and restored notes, edits/deletes and copies without extensions',async()=>{
  (window as any).happyDOM.setURL('http://localhost:61234/reader/sample');
  document.head.innerHTML='<meta name="answerlens-token" content="test-key">';
  const oldHighlight=(globalThis as any).Highlight,oldCSS=globalThis.CSS;
  (globalThis as any).Highlight=class extends Set {priority=0};
  Object.defineProperty(globalThis,'CSS',{configurable:true,value:{highlights:new Map(),supports:()=>true,escape:oldCSS.escape.bind(oldCSS)}});
  const calls:any[]=[],copied:string[]=[];
  const markdown='## 理解一条回答\n\n这是需要理解的段落，含 $j$。\n\n$$\n\\frac{M}{\\varepsilon} + \\boxed{\\pi = \\pi P}\n$$\n\n### 子章节\n\n子章节正文。\n\n## 下一节\n\n下一节正文。';
  const state:any={id:'sample',title:'理解一条回答',ancestors:[{id:'grandparent',title:'上层文档'},{id:'parent',title:'父文档'}],markdown,documentHash:'a'.repeat(64),
    annotations:{annotations:[{id:'note-1',type:'COMMENT',blockId:'block-1',quoteBlockIds:['block-1','block-2'],originalText:'需要理解',text:'原来保存的疑问',startOffset:2,endOffset:6,createdA:1}],codeAnnotations:[]},
    replies:[{id:'reply-1',questionId:'note-1',title:'示例回复',body:'这是回复正文。\n\n\\#chatgpt-mermaid-legacy{font-family:sans-serif;} @keyframes sample{}',childDocumentId:'legacy-reply',documentHash:'b'.repeat(64),diagrams:[{line:3,fingerprint:'legacy',code:'flowchart LR\nA --> B'}]},
      {id:'reply-2',questionId:'note-1',title:'第二条回复',body:'另一条回复正文。'}],
    progress:{version:2,documentHash:'a'.repeat(64),blocks:{},legacyReadBlocks:[]}};
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied.push(text);}}});
  const library = {documents:[{id:'sample',title:state.title,archived:false},{id:'reply-source-doc',title:'回复归档',archived:false,readPercent:50}],folders:[]};
  let beforeMark: (() => Promise<void>) | undefined;
  globalThis.fetch=(async(input:any,init:any)=>{
    const url=new URL(String(input),location.href);calls.push({url:url.pathname,method:init?.method||'GET'});
    let result:any={};
    if(url.pathname==='/api/reader/documents')result=library;
    else if(url.pathname.endsWith('/reply-source-doc/library')) {
      const action=JSON.parse(init.body);
      if(action.op==='archive') library.documents[1].archived=action.archived;
      result=library;
    }
    else if (url.pathname.endsWith('/documents/sample/graph')) result={
      nodes:[{id:'sample',title:state.title},{id:'parent',title:'另一篇'},{id:'legacy-reply',title:'追问回复'}],
      edges:[{from:'sample',to:'parent',kind:'sequence'},{from:'sample',to:'legacy-reply',kind:'reply'}],
    };
    else if (url.pathname.endsWith('/documents/legacy-reply')) result={
      id:'legacy-reply',title:'追问回复',markdown:'图谱追问正文',documentHash:'b'.repeat(64),
    };
    else if (url.pathname.endsWith('/documents/parent') || url.pathname.endsWith('/documents/grandparent')) {
      const id = url.pathname.split('/').at(-1);
      result = {id,title:id === 'parent' ? '父文档' : '上层文档',markdown:'## 父文档原文',documentHash:id};
    }
    else if(url.pathname.endsWith('/reply-source-doc')) result={id:'reply-source-doc',title:'回复归档',documentHash:'c'.repeat(64),markdown:'## [AL:sample:note-1] 归档回复\n\n归档正文'};
    else if(url.pathname.endsWith('/progress')) {
      const data=JSON.parse(init.body);
      for(const meta of data.descriptors||[])state.progress.blocks[meta.blockId] ||= {...meta,readRanges:[]};
      if(data.op==='mark') await beforeMark?.();
      if(data.op==='mark')for(const change of data.changes) {
        const block=state.progress.blocks[change.blockId];block.readRanges=updateRanges(block.readRanges,change.start,change.end,data.isRead);
      }
      result=state.progress;
    } else if(url.pathname.endsWith('/replies') && init?.method==='POST') {
      const [reply]=JSON.parse(init.body).replies;
      expect(reply.questionId).toBe('note-1');
      expect(reply.body).toBe('直接粘贴的 **回答**');
      result={replies:[...state.replies,{...reply,id:'direct-reply',childDocumentId:'direct-answer'}]};
    } else if(url.pathname.endsWith('/annotations')) {
      const data=JSON.parse(init.body);
      if(data.op==='delete')state.annotations.annotations=state.annotations.annotations.filter((a:any)=>a.id!==data.id);
      else if(data.op==='mark-copied')state.annotations.annotations=state.annotations.annotations.map((a:any)=>data.ids.includes(a.id)?{...a,copiedToChatGPT:true}:a);
      else {const at=state.annotations.annotations.findIndex((a:any)=>a.id===data.annotation.id);if(at>=0)state.annotations.annotations[at]=data.annotation;else state.annotations.annotations.push(data.annotation);}
      result={snapshot:JSON.parse(JSON.stringify(state.annotations))};
    } else result=JSON.parse(JSON.stringify(state));
    return new Response(JSON.stringify(result),{headers:{'Content-Type':'application/json'}});
  }) as typeof fetch;
  try {
    const {App}=await import('../src/App');host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async()=>{root!.render(<App/>);await new Promise(r=>setTimeout(r,250));});
    await act(async()=>{await new Promise(r=>setTimeout(r,200));});
    expect(host.textContent).toContain('AnswerLens');expect(host.querySelector('.katex')).not.toBeNull();
    expect(host.querySelector('.note-card')?.textContent).toContain('原来保存的疑问');
    expect(host.querySelectorAll('.note-context .note-quote .katex')).toHaveLength(2);
    const displayMath = host.querySelector<HTMLElement>('.answer-document .katex-display')!;
    const fittedMath = displayMath.querySelector<HTMLElement>('.katex')!;
    const visualMath = fittedMath.querySelector<HTMLElement>('.katex-html')!;
    const widthOfMath = visualMath.getBoundingClientRect;
    const testMathStyle = document.createElement('style');
    testMathStyle.textContent = '.katex-display > .katex { font-size: 20px; }';
    document.head.append(testMathStyle);
    let mathWidth = 101;
    Object.defineProperty(displayMath, 'clientWidth', {configurable:true, get:()=>mathWidth});
    visualMath.getBoundingClientRect = () => new DOMRect(0, 0, 200, 80);
    const resizeMath = () => act(async()=>{
      window.dispatchEvent(new Event('resize'));
      await new Promise(resolve=>requestAnimationFrame(resolve));
    });
    try {
      await resizeMath();
      expect(fittedMath.style.fontSize).toBe('10px');
      mathWidth = 240;
      await resizeMath();
      expect(fittedMath.style.fontSize).toBe('');
    } finally {
      Reflect.deleteProperty(displayMath,'clientWidth');
      visualMath.getBoundingClientRect = widthOfMath;
      testMathStyle.remove();
    }

    const replyButtons = () => [...host!.querySelectorAll<HTMLButtonElement>('button.linked-reply')];
    const overview = () => host!.querySelector<HTMLElement>('.notes-overview')!;
    const replyReader = () => host!.querySelector('.notes-panel > .reply-reader');
    const list = host.querySelector<HTMLElement>('.notes-list')!;
    list.scrollTop = 24;
    const firstReply = replyButtons()[0];
    expect(firstReply.textContent).toBe('');
    expect(firstReply.getAttribute('aria-label')).toContain('查看回复');
    const fullReplyLink=firstReply.parentElement?.querySelector('.open-reply-reading');
    expect(fullReplyLink?.nextElementSibling).toBe(firstReply);
    expect(firstReply.nextElementSibling?.textContent).toBe('示例回复');
    expect(fullReplyLink?.getAttribute('href')).toBe('/reader/legacy-reply');
    expect(fullReplyLink?.getAttribute('aria-label')).toContain('在中间栏打开回复');
    expect(replyButtons()[1].parentElement?.querySelector('.open-reply-reading')).toBeNull();
    await act(async()=>{firstReply.focus();});
    expect(document.querySelector('[data-pn-tooltip]')?.textContent).toContain('示例回复');
    await act(async()=>{firstReply.blur();});
    const questionAnchor = host.querySelector<HTMLElement>(
      '.answer-document [data-bind-id="note-1"], .answer-document [data-highlight-id="note-1"]',
    ) ?? host.querySelector<HTMLElement>('.answer-document [data-block-id="block-1"]')!;
    const questionMark=host.querySelector('.answer-document .comment[data-bind-id="note-1"], .answer-document .comment[data-highlight-id="note-1"]')!;
    const mainReader=host.querySelector('.answer-document')!;
    const questionTip=()=>document.querySelector('.body-question-tooltip')?.textContent;
    await act(async()=>{questionMark.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));});
    expect(questionTip()).toBe('原来保存的疑问');
    expect(mainReader.hasAttribute('data-question-hover')).toBe(true);
    await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));});
    expect(questionTip()).toBeUndefined();
    expect(mainReader.hasAttribute('data-question-hover')).toBe(false);
    const jumps: ScrollIntoViewOptions[] = [];
    questionAnchor.scrollIntoView = options => {
      if (options && typeof options !== 'boolean') jumps.push(options);
    };
    await act(async()=>{firstReply.click();});
    expect(jumps).toHaveLength(1);
    expect(jumps[0].block).toBe('center');
    expect(overview().hidden).toBe(true);
    expect(replyReader()?.querySelector('.linked-reply-body')?.textContent).toContain('这是回复正文。');
    expect(replyReader()?.querySelector('.diagram-replaced')?.textContent).toContain('chatgpt-mermaid-legacy');
    expect(replyReader()?.querySelector('.diagram-repair [data-diagram-block="mermaid"]')).not.toBeNull();
    const bottomCollapse = replyReader()!.querySelector<HTMLButtonElement>('.linked-reply-actions button')!;
    await act(async()=>{bottomCollapse.click();});
    expect(replyReader()).toBeNull();
    expect(overview().hidden).toBe(false);
    expect(list.scrollTop).toBe(24);
    expect(document.activeElement).toBe(firstReply);
    const highlightedQuestion = host.querySelector<HTMLElement>(
      '.answer-document [data-bind-id="note-1"], .answer-document [data-highlight-id="note-1"]',
    )!;
    expect(highlightedQuestion).not.toBeNull();
    await act(async()=>{highlightedQuestion.click();});
    expect(overview().hidden).toBe(true);
    expect(replyReader()?.querySelector('.linked-reply-body')?.textContent).toContain('另一条回复正文。');
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    expect(overview().hidden).toBe(true);
    expect(replyReader()?.querySelector('.linked-reply-body')?.textContent).toContain('另一条回复正文。');
    await act(async()=>{replyReader()!.querySelector<HTMLButtonElement>('.reply-reader-header button')!.click();});
    expect(overview().hidden).toBe(false);
    expect(host.querySelector('.note-context')?.textContent).toContain('原来保存的疑问');

    expect([...host.querySelectorAll('button')].some(button=>/Send feedback|Approve|Agent/.test(button.textContent||''))).toBe(false);
    expect(calls.every(call=>call.url.startsWith('/api/reader/'))).toBe(true);
    const splitter = host.querySelector<HTMLElement>('.notes-resize')!;
    splitter.parentElement!.getBoundingClientRect = () => new DOMRect(0,0,330,500);
    await act(async()=>{
      splitter.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
    });
    expect(host.querySelector<HTMLElement>('.workspace')!.style.getPropertyValue('--notes-width')).toBe('350px');
    const contentsTitle = host.querySelector('.outline-title button');
    await act(async()=>{host!.querySelector<HTMLButtonElement>('[aria-label="收起目录"]')!.click();});
    expect(host.querySelector('.answer-outline')?.hasAttribute('inert')).toBe(true);
    expect(host.querySelector('.outline-shell')?.getAttribute('data-expanded')).toBe('false');
    const reopenOutline = host.querySelector<HTMLButtonElement>('.outline-title button')!;
    expect(reopenOutline===contentsTitle).toBe(true);
    expect(document.activeElement).toBe(reopenOutline);
    await act(async()=>{reopenOutline.click();});
    expect(document.activeElement).toBe(host.querySelector('[aria-label="收起目录"]'));
    expect(host.querySelector('.answer-outline')?.hasAttribute('inert')).toBe(false);
    expect(host.querySelector('.outline-title')?.textContent).toBe('目录');
    const outlineSplitter = host.querySelector<HTMLElement>('.outline-resize')!;
    outlineSplitter.parentElement!.getBoundingClientRect = () => new DOMRect(0,0,200,500);
    await act(async()=>{
      outlineSplitter.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    });
    expect(host.querySelector<HTMLElement>('.workspace')!.style.getPropertyValue('--outline-width')).toBe('220px');
    const leftShell = host.querySelector('.outline-shell');
    const switchLeftView = async () => {
      await act(async()=>{host!.querySelector<HTMLButtonElement>('.outline-shell .left-view-switch')!.click();});
    };
    expect(host.querySelector('.header-start button')).toBeNull();
    await switchLeftView();
    expect(host.querySelector('.outline-shell')).toBe(leftShell);
    expect(leftShell?.querySelector('.outline-title')?.textContent).toContain('阅读库');
    expect(leftShell?.querySelector('.reading-library .left-panel-item[aria-current="page"]')).not.toBeNull();
    expect(leftShell?.querySelector('.reading-library .left-panel-item[aria-current="page"]')?.getAttribute('title')).toBe('已读 0%');
    expect(leftShell?.querySelector('.reading-library a[href="/reader/reply-source-doc"]')?.getAttribute('title')).toBe('已读 50%');
    const libraryButton = (label: string) => [...leftShell!.querySelectorAll('button'), ...document.querySelectorAll('.library-popover button')].find(button=>button.textContent===label)!;
    const sourceMenu = () => leftShell!.querySelector<HTMLButtonElement>('[aria-label="文档操作: 回复归档"]')!;
    const confirm = window.confirm;
    const confirmations: string[] = [];
    window.confirm = message => {confirmations.push(message ?? '');return false;};
    try {
      await act(async()=>{sourceMenu().click();});
      await act(async()=>{libraryButton('永久删除').click();});
      expect(calls.some(call=>call.url.endsWith('/reply-source-doc/library'))).toBe(false);
      await act(async()=>{libraryButton('归档').click();});
      expect(sourceMenu()).toBeNull();
      await act(async()=>{libraryButton('已归档').click();});
      await act(async()=>{sourceMenu().click();});
      await act(async()=>{libraryButton('永久删除').click();});
      expect(confirmations).toHaveLength(2);
      expect(library.documents).toHaveLength(2);
      await act(async()=>{libraryButton('恢复到阅读库').click();});
      expect(sourceMenu()).toBeNull();
    } finally { window.confirm = confirm; }

    await act(async()=>{host!.querySelector<HTMLButtonElement>('[aria-label="收起阅读库"]')!.click();});
    expect(leftShell?.getAttribute('data-expanded')).toBe('false');
    await act(async()=>{leftShell!.querySelector<HTMLButtonElement>('[aria-label="展开阅读库"]')!.click();});
    await switchLeftView();
    expect(leftShell?.getAttribute('data-expanded')).toBe('true');
    expect(leftShell?.querySelector('.answer-outline .left-panel-item')).not.toBeNull();
    const markerRow=leftShell!.querySelector('.outline-mark-row')!;
    const markButton=markerRow.querySelector<HTMLButtonElement>('.outline-mark-trigger')!;
    const markKey='answerlens-outline-marks:'+JSON.stringify([state.id,state.documentHash]);
    for (const [symbol,label] of [['❓','问号标记'],['❕','感叹号标记'],['❌','叉号标记']]) {
      await act(async()=>{markButton.click();});
      const choice=[...markerRow.querySelectorAll('button')].find(button=>button.getAttribute("aria-label")===label)!;
      await act(async()=>{choice.click();});
      expect(markButton.getAttribute("aria-label")).toContain(label);
      expect(Object.values(JSON.parse(localStorage.getItem(markKey)!))).toEqual([symbol]);
    }
    await act(async()=>{markButton.click();});
    await act(async()=>{markerRow.querySelector<HTMLButtonElement>('button[aria-label="清除目录标记"]')!.click();});
    expect(localStorage.getItem(markKey)).toBeNull();


    const outline = () => [...host!.querySelectorAll<HTMLButtonElement>('.answer-outline .left-panel-item[title]')];
    expect(outline().map(button=>button.title)).toEqual(['已读 0%', '已读 0%', '已读 0%']);
    const dropPanel = host.querySelector('.notes-panel')!;
    const dragToReader = async (index: number) => {
      const transfer = new DataTransfer();
      const dragEvent = (type: string) => Object.defineProperty(
        new Event(type, {bubbles:true, cancelable:true}), 'dataTransfer', {value:transfer});
      await act(async () => {
        outline()[index].dispatchEvent(dragEvent('dragstart'));
        dropPanel.dispatchEvent(dragEvent('dragover'));
        dropPanel.dispatchEvent(dragEvent('drop'));
      });
    };
    const parentLink = host.querySelector<HTMLAnchorElement>('.document-name a[href="/reader/parent"]')!;
    expect(parentLink.getAttribute('draggable')).toBe('true');
    const parentTransfer = new DataTransfer();
    await act(async()=>{
      for (const [target,type] of [[parentLink,'dragstart'],[dropPanel,'drop']] as const) {
        target.dispatchEvent(Object.defineProperty(new Event(type,{bubbles:true,cancelable:true}),
          'dataTransfer',{value:parentTransfer}));
      }
    });
    expect(host.querySelector('.section-reader-scroll')?.textContent).toContain('父文档原文');
    expect(location.pathname).toBe('/reader/sample');
    const invalidFileDrop = Object.defineProperty(new Event('drop',{bubbles:true,cancelable:true}), 'dataTransfer', {
      value:{types:['Files'],files:[new File(['text'],'notes.txt',{type:'text/plain'})]},
    });
    await act(async()=>{dropPanel.dispatchEvent(invalidFileDrop);});
    expect(invalidFileDrop.defaultPrevented).toBe(true);
    expect(dropPanel.querySelector('[role="alert"]')?.textContent).toBe('请拖入一个 PDF 文件');
    const originalPageScroll = window.scrollY;
    await dragToReader(1);
    const sectionReader = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    expect(sectionReader.textContent).toContain('这是需要理解的段落');
    expect(sectionReader.textContent).toContain('子章节正文');
    expect(sectionReader.textContent).toContain('下一节正文');
    await dragToReader(2);
    expect(host.querySelector('.section-reader-scroll')).toBe(sectionReader);
    await act(async()=>{
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Q',shiftKey:true,bubbles:true,cancelable:true}));
    });
    const wholeQuestionInput = host.querySelector<HTMLTextAreaElement>('.notes-overview .composer textarea')!;
    expect(document.activeElement).toBe(wholeQuestionInput);
    expect(wholeQuestionInput.closest('.composer')?.textContent).toContain('针对整段回答');
    await act(async()=>{[...wholeQuestionInput.closest('.composer')!.querySelectorAll('button')].find(b=>b.textContent==='取消')!.click();});
    expect(host.querySelector('.section-reader-scroll')).toBeNull();
    expect(window.scrollY).toBe(originalPageScroll);
    const headings = [...host.querySelectorAll<HTMLElement>('.answer-document [data-block-type="heading"]')];
    const expectTitleColors = () => {
      headings.forEach((heading, index) => {
        expect(heading.style.getPropertyValue('--al-section-color')).toBe(outline()[index].style.getPropertyValue('--al-section-color'));
        expect(heading.style.getPropertyValue('--al-section-color')).toContain('color-mix(');
      });
    };
    expectTitleColors();
    const outlineList = host.querySelector<HTMLElement>('.outline-scroll')!;
    const activeOutline = () => outline().findIndex(item => item.getAttribute('aria-current') === 'location');
    const originals = headings.map(heading => heading.getBoundingClientRect);
    const listRect = outlineList.getBoundingClientRect;
    const childRect = outline()[1].getBoundingClientRect;
    const simulateScroll = async (top: number) => {
      headings.forEach((heading, index) => {
        heading.getBoundingClientRect = () => new DOMRect(0, (window.innerHeight + document.querySelector('.app-header')!.getBoundingClientRect().bottom)/2 + top + index * 200, 100, 20);
      });
      await act(async () => {
        window.dispatchEvent(new Event('scroll'));
        await new Promise(resolve => requestAnimationFrame(resolve));
      });
    };
    try {
      outlineList.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
      outline()[1].getBoundingClientRect = () => new DOMRect(0, 120, 100, 20);
      await simulateScroll(200);
      expect(activeOutline()).toBe(-1);
      await simulateScroll(-100);
      expect(activeOutline()).toBe(0);
      const oldScroll = window.scrollY;
      await simulateScroll(-250);
      expect(activeOutline()).toBe(1);
      expect(outlineList.scrollTop).toBe(40);
      expect(window.scrollY).toBe(oldScroll);
      const parentCheck=host.querySelector<HTMLButtonElement>('.heading-parent-read')!;
      await act(async()=>{parentCheck.click();});
      expect(outline().map(button=>button.title)).toEqual(['已读 100%', '已读 100%', '已读 0%']);
      expect(parentCheck.disabled).toBe(true);
      await simulateScroll(-100);
      expect(activeOutline()).toBe(0);
      await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-unread')!.click();});
    } finally {
      headings.forEach((heading, index) => {heading.getBoundingClientRect = originals[index];});
      outlineList.getBoundingClientRect = listRect;
      outline()[1].getBoundingClientRect = childRect;
    }

    const askSection = host.querySelector<HTMLButtonElement>('.heading-question')!;
    expect(askSection.nextElementSibling?.className).toBe('heading-read');
    await act(async()=>{askSection.click();});
    const sectionComposer = host.querySelector('.selection-composer')!;
    expect(sectionComposer.textContent).toContain('针对本节');
    expect(sectionComposer.textContent).toContain('子章节正文');
    expect(sectionComposer.textContent).not.toContain('下一节正文');
    await act(async()=>{
      [...sectionComposer.querySelectorAll('button')].find(button=>button.textContent==='取消')!.click();
    });
    expect(host.querySelector('.selection-composer')).toBeNull();
    const sectionActions = () => [...host!.querySelector('.heading-actions')!.querySelectorAll('button:not(.heading-question)')].map(button=>button.className);
    expect(sectionActions()).toEqual(['heading-read']);
    const formula = host.querySelector('.answer-document .math-block')!;
    const fold=host.querySelector<HTMLButtonElement>('.answer-document .section-fold')!;
    const foldHeading=fold.closest('[data-block-id]')!;
    await act(async()=>{fold.click();});
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(foldHeading.hasAttribute('data-section-folded')).toBe(false);
    expect(formula.closest('[data-section-folded]')).not.toBeNull();
    await act(async()=>{fold.click();});
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(formula.closest('[data-section-folded]')).toBeNull();

    const mode=host.querySelector<HTMLSelectElement>('.reading-heat-settings select')!;
    const progressBar=host.querySelector<HTMLProgressElement>('.reading-progress')!;
    const manualPercent=progressBar.value;
    const storedProgress=JSON.stringify(state.progress);
    const heatKey='answerlens-reading-heat:'+JSON.stringify([state.id,state.documentHash]);
    localStorage.setItem(heatKey,JSON.stringify({'block-1':6000,[formula.getAttribute('data-block-id')!]:6000}));
    async function chooseMode(value:string) {
      await act(async()=>{mode.value=value;mode.dispatchEvent(new Event('change',{bubbles:true}));});
    }
    await chooseMode('automatic');
    expect(formula.hasAttribute('data-reading-heat')).toBe(true);
    expect((formula as HTMLElement).style.getPropertyValue('--al-dwell')).toBe('50%');
    expect(progressBar.value).toBeGreaterThan(manualPercent);
    expect(host.querySelector('.heading-read')).toBeNull();
    const heatSlider=host.querySelector<HTMLInputElement>('.reading-heat-time input[type="range"]')!;
    const heatSeconds=host.querySelector<HTMLInputElement>('.reading-heat-seconds')!;
    const setInputValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;
    async function moveHeatSlider(value:string) {
      await act(async()=>{
        setInputValue.call(heatSlider,value);
        heatSlider.dispatchEvent(new Event('input',{bubbles:true}));
      });
    }
    await moveHeatSlider('0.5');
    expect(heatSeconds.value).toBe('120');
    expect(host.querySelector('.reading-progress')).not.toBeNull();
    await moveHeatSlider('1');
    expect(heatSeconds.value).toBe('∞');
    expect(host.querySelector('.reading-progress')).toBeNull();
    expect(host.querySelector('.answer-document')?.hasAttribute('data-reading-progress-off')).toBe(true);
    expect((formula as HTMLElement).style.getPropertyValue('--al-dwell')).toBe('0%');
    async function typeHeatSeconds(value:string) {
      await act(async()=>{
        heatSeconds.focus();
        setInputValue.call(heatSeconds,value);
        heatSeconds.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await act(async()=>{heatSeconds.blur();});
    }
    await typeHeatSeconds('1');
    expect(heatSeconds.value).toBe('∞');
    await typeHeatSeconds('600');
    expect(heatSeconds.value).toBe('600');
    expect(Number(heatSlider.value)).toBeCloseTo(1-118/716,8);
    expect(heatSlider.max).toBe('1');
    expect((formula as HTMLElement).style.getPropertyValue('--al-dwell')).toBe('1%');
    await moveHeatSlider('1');
    expect(heatSeconds.value).toBe('∞');
    await typeHeatSeconds('12');
    expect(Number(heatSlider.value)).toBeCloseTo(1-118/128,8);
    expect((formula as HTMLElement).style.getPropertyValue('--al-dwell')).toBe('50%');
    expect(host.querySelector('.reading-progress')).not.toBeNull();
    await chooseMode('manual');
    expect(formula.hasAttribute('data-reading-heat')).toBe(false);
    expect(host.querySelector<HTMLProgressElement>('.reading-progress')!.value).toBe(manualPercent);
    expect(JSON.stringify(state.progress)).toBe(storedProgress);
    localStorage.removeItem(heatKey);
    expect(formula.querySelector('.frac-line')).not.toBeNull();
    expect(formula.querySelector('.fbox')).not.toBeNull();
    async function toggleFormulaMarker() {
      await act(async()=>{
        const formulaRange=document.createRange();
        formulaRange.selectNode(formula);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(formulaRange);
        document.dispatchEvent(new Event('selectionchange'));
      });
      await act(async()=>{host!.querySelector<HTMLButtonElement>('button[aria-label="添加或移除高亮"]')!.click();});
    }
    await toggleFormulaMarker();
    expect(formula.hasAttribute('data-answerlens-math-marker')).toBe(true);
    expect((CSS as any).highlights.get('answerlens-marker').size).toBe(0);
    await toggleFormulaMarker();
    expect(formula.hasAttribute('data-answerlens-math-marker')).toBe(false);
    expect(formula.hasAttribute('data-answerlens-math-unread')).toBe(true);
    const paragraph=host.querySelector('p[data-block-id="block-1"]')!,first=paragraph.firstChild!;
    await act(async()=>{
      const range=document.createRange();range.setStart(first,0);range.setEnd(first,1);
      const selection=getSelection()!;selection.removeAllRanges();selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      paragraph.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
      await new Promise(r=>setTimeout(r,50));
    });
    const readButton=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='标记已读')!;
    expect(readButton).toBeDefined();
    await act(async()=>{readButton.click();await new Promise(r=>setTimeout(r,150));});
    expect(state.progress.blocks['block-1'].readRanges).toEqual([[0,1]]);
    expect(sectionActions()).toEqual(['heading-read','heading-unread']);
    expect(outline()[0].title).toMatch(/^已读 [1-9]\d?%$/);
    expectTitleColors();
    expect(outline()[1].title).toBe('已读 0%');
    await dragToReader(1);
    const preview = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    preview.scrollTop = 45;
    const questionPageTop = window.scrollY;
    const addQuestion=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='添加疑问')!;
    await act(async()=>{addQuestion.click();});
    let question=host.querySelector('.selection-composer textarea') as HTMLTextAreaElement;
    expect(question.closest('.notes-panel')).toBeNull();
    expect(document.activeElement).toBe(question);
    expect(question.value).toBe('能把这里解释得更清楚一些吗？');
    expect(question.selectionStart).toBe(0);
    expect(question.selectionEnd).toBe(question.value.length);
    expect(host.querySelector('.reading-toolbar')).toBeNull();
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(question,'这个词为什么这样用？');question.dispatchEvent(new Event('input',{bubbles:true}));});
    const enter = (options: KeyboardEventInit = {}) => question.dispatchEvent(
      new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...options}));
    await act(async()=>{
      expect(enter({shiftKey:true})).toBe(true);
      expect(enter({isComposing:true})).toBe(true);
    });
    expect(state.annotations.annotations).toHaveLength(1);
    await act(async()=>{expect(enter()).toBe(false);});
    expect(state.annotations.annotations).toHaveLength(2);
    expect(host.textContent).toContain('这个词为什么这样用？');
    expect(host.querySelector('.section-reader-scroll')).toBe(preview);
    expect(preview.scrollTop).toBe(45);
    expect(window.scrollY).toBe(questionPageTop);
    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[aria-labelledby="section-reader-title"] button')!.click();
    });
    const copy=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='生成并复制 ChatGPT 提示词')!;
    const copyWithDetail = async (label = '标准') => {
      const slider=host!.querySelector<HTMLInputElement>('.detail-settings input[type=range]')!;
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(slider,String(['极简','简要','标准','详细','深入'].indexOf(label)));
        slider.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await act(async()=>{copy.click();});
    };
    expect(copy.disabled).toBe(true);
    const checkboxes = [...host.querySelectorAll<HTMLInputElement>('.notes-list input[type="checkbox"]')];
    const firstCard = checkboxes[0].closest<HTMLElement>('.note-card')!;
    await act(async()=>{firstCard.click();});
    expect(checkboxes[0].checked).toBe(true);
    await act(async()=>{firstCard.click();});
    expect(checkboxes[0].checked).toBe(true);
    expect(host.querySelector('.detail-settings')).toBeNull();
    await act(async()=>{host!.querySelector<HTMLInputElement>('.detail-enabled')!.click();});
    await copyWithDetail('极简');
    expect(copied[0]).toContain('每问用一两句话');
    expect(copied[0]).toContain('请用中文回答每道问题。');
    expect(copied[0]).toContain('[AL:sample:note-1]');
    expect(copied[0]).toContain('$j$');
    expect(copied[0]).toContain('\\frac{M}{\\varepsilon}');
    expect(copied).toHaveLength(1);expect(copied[0]).toContain('原来保存的疑问');expect(copied[0]).not.toContain('这个词为什么这样用？');
    expect(state.annotations.annotations[0].copiedToChatGPT).toBe(true);
    expect(state.annotations.annotations[1].copiedToChatGPT).not.toBe(true);
    const edit=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='编辑')!;
    await act(async()=>{edit.click();});
    const textarea=host.querySelector('.composer textarea') as HTMLTextAreaElement;
    expect(host.querySelectorAll('.composer .note-quote .katex')).toHaveLength(2);
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(textarea,'改过的阅读疑问');textarea.dispatchEvent(new Event('input',{bubbles:true}));});
    const save=[...host.querySelectorAll('button')].find(b=>b.textContent==='保存疑问')!;
    await act(async()=>{save.click();await new Promise(r=>setTimeout(r,0));});
    expect(host.querySelector('.note-card')?.textContent).toContain('改过的阅读疑问');
    await act(async()=>{[...host!.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='编辑')!.click();});
    const saveCopyInput = host.querySelector<HTMLTextAreaElement>('.composer textarea')!;
    const composerEnter = (options: KeyboardEventInit) => saveCopyInput.dispatchEvent(
      new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...options}));
    expect(composerEnter({shiftKey:true})).toBe(true);
    await act(async()=>{expect(composerEnter({metaKey:true})).toBe(false);await new Promise(r=>setTimeout(r,0));});
    expect(copied.at(-1)).toContain('改过的阅读疑问');
    expect(copied.at(-1)).not.toContain('这个词为什么这样用？');
    expect(state.annotations.annotations.find((note:any)=>note.text==='改过的阅读疑问').copiedToChatGPT).toBe(true);
    const replyLanguage = () => host!.querySelector<HTMLSelectElement>('.settings-reply-language select')!;
    await act(async()=>{
      replyLanguage().value = 'en';
      replyLanguage().dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(document.documentElement.lang).toBe('zh-CN');
    await copyWithDetail('深入');
    expect(copied.at(-1)).toContain('请用英文回答每道问题。');
    expect(copied.at(-1)).toContain('每问给出完整推导');
    expect(copied.at(-1)).toContain('改过的阅读疑问');
    const selectAll=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='全选')!;
    await act(async()=>{selectAll.click();});
    await copyWithDetail();
    expect(host.querySelector('.detail-settings textarea')).toBeNull();
    expect(copied.at(-1)).not.toContain('回答详略：');
    expect(copied.at(-1)).toContain('这个词为什么这样用？');
    const clear=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='清空')!;
    expect(clear.nextElementSibling).toBe(copy);
    await act(async()=>{clear.click();});
    expect(copy.disabled).toBe(true);
    await act(async()=>{checkboxes[0].click();});
    navigator.clipboard.writeText=async()=>{throw new Error('denied');};
    await copyWithDetail();
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="手动复制疑问"]')?.value).toContain('改过的阅读疑问');
    await act(async()=>{[...host!.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')==='导入回复')!.click();});
    const importer = host.querySelector('.reply-import')!;
    const replyMarkdown = importer.querySelector('textarea')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(replyMarkdown,
        '## **[AL:sample:note-1] 粘贴回复**\n\n粘贴正文');
      replyMarkdown.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(importer.querySelector('.reply-preview select')?.getAttribute('aria-label')).toBe('关联疑问 1');
    expect(importer.querySelector<HTMLSelectElement>('.reply-preview select')?.value).toBe('note-1');
    const source = importer.querySelector<HTMLSelectElement>('#reply-source')!;
    await act(async()=>{
      source.value = 'reply-source-doc';
      source.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(importer.querySelector('.reply-preview summary')?.textContent).toBe('归档回复');
    expect(importer.querySelector<HTMLSelectElement>('.reply-preview select')?.value).toBe('note-1');
    expect(calls.some(call=>call.url.endsWith('/replies') && call.method==='POST')).toBe(false);
    await act(async()=>{[...importer.querySelectorAll('button')].find(button=>button.textContent==='取消')!.click();});
    const addAnswer=host.querySelector<HTMLButtonElement>('.note-card button[aria-label="添加回答"]')!;
    await act(async()=>{addAnswer.click();});
    const direct=host.querySelector('.note-card .reply-import')!;
    const answer=direct.querySelector('textarea')!;
    const saveAnswer=[...direct.querySelectorAll('button')].find(button=>button.textContent==='保存回答')!;
    expect(saveAnswer.disabled).toBe(true);
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(answer,'直接粘贴的 **回答**');
      answer.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>{saveAnswer.click();});
    expect(host.querySelector('.note-card .reply-import')).toBeNull();
    expect(host.querySelector('a[href="/reader/direct-answer"]')).not.toBeNull();
    window.confirm=()=>true;
    const remove=[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='删除')!;
    await act(async()=>{remove.click();await new Promise(r=>setTimeout(r,0));});
    expect(host.querySelectorAll('.note-card')).toHaveLength(1);expect(state.annotations.annotations).toHaveLength(1);expect(copy.disabled).toBe(true);
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-read')!.click();});
    expect(formula.hasAttribute('data-answerlens-math-unread')).toBe(false);
    expectTitleColors();
    expect(sectionActions()).toEqual(['heading-unread']);
    formula.classList.add('annotation-highlight', 'math-block-annotation', 'comment');
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-unread')!.click();});
    expect(sectionActions()).toEqual(['heading-read']);
    expect(formula.hasAttribute('data-answerlens-math-unread')).toBe(true);
    formula.classList.remove('annotation-highlight', 'math-block-annotation', 'comment');
    expectTitleColors();
    expect(outline().map(button=>button.title)).toEqual(['已读 0%', '已读 0%', '已读 0%']);
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-read')!.click();});
    expect(outline().map(button=>button.title)).toEqual(['已读 100%', '已读 100%', '已读 0%']);
    const clickButton = async (text: string) => {
      await act(async()=>{[...host!.querySelectorAll('button')].find(button=>button.textContent===text)!.click();});
    };
    const input = (index = 0) => host!.querySelectorAll<HTMLInputElement>('.reading-palette input[type="color"]')[index];
    host.querySelector<HTMLDetailsElement>('.settings')!.open = true;
    const setLanguage = async (value: string) => {
      const select = host!.querySelector<HTMLSelectElement>('.settings-language select')!;
      await act(async()=>{
        select.value = value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      });
    };
    await setLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    expect(host.querySelector('.reading-progress')?.getAttribute('aria-label')).toBe('Reading progress');
    expect(host.querySelector('.settings summary')?.getAttribute('aria-label')).toBe('Settings');
    await setLanguage('zh-CN');
    const themeSelect = () => host!.querySelector<HTMLSelectElement>('.settings-theme select')!;
    const setTheme = async (value: string) => {
      await act(async()=>{
        themeSelect().value = value;
        themeSelect().dispatchEvent(new Event('change',{bubbles:true}));
      });
    };
    expect([...themeSelect().options].map(option=>option.value)).toEqual(['system','light','dark']);
    await setTheme('system');
    expect(document.documentElement.classList.contains('light')).toBe(!matchMedia('(prefers-color-scheme: dark)').matches);
    const originalTheme = 'dark';
    await setTheme(originalTheme);
    expect(document.documentElement.classList.contains('mint-dark')).toBe(true);
    expect(input().value).toBe('#d2d7e1');
    expect(input(1).value).toBe('#6ebe9b');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),'#7799bb');
      input().dispatchEvent(new Event('input',{bubbles:true}));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(1),'#88aa77');
      input(1).dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(document.documentElement.style.getPropertyValue('--al-unread')).toBe('#7799bb');
    const palette = (name: string) => [...host!.querySelectorAll<HTMLButtonElement>('.accent-palettes button')].find(button=>button.textContent===name)!;
    expect(palette('薄荷绿').getAttribute('aria-pressed')).toBe('true');
    await act(async()=>{palette('雾蓝').click();});
    expect(document.documentElement.classList.contains('mint-dark')).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--al-accent')).toBe('#91b4db');
    expect(document.documentElement.style.getPropertyValue('--al-unread')).toBe('#7799bb');
    expect(document.documentElement.style.getPropertyValue('--al-read')).toBe('#88aa77');
    await setTheme('light');
    expect(document.documentElement.style.getPropertyValue('--al-accent')).toBe('#345d89');
    expect(input().value).toBe('#806037');
    expect(input(1).value).toBe('#29313d');
    await setTheme(originalTheme);
    const follow = (index: number) => host!.querySelectorAll<HTMLInputElement>('.reading-color-follow input')[index];
    await act(async()=>{follow(0).click();});
    expect(input().value).toBe('#91b4db');
    expect(input(1).value).toBe('#88aa77');
    await act(async()=>{follow(1).click();});
    expect(input(1).value).toBe('#c4d0df');
    await setTheme('light');
    expect(input().value).toBe('#345d89');
    await setTheme(originalTheme);
    await act(async()=>{follow(1).click();});
    expect(input(1).value).toBe('#88aa77');
    await setLanguage('en');
    const globalQuestion = [...host.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')===translate('en','＋ 整体疑问'))!;
    await act(async()=>{globalQuestion.click();});
    const defaultInput = host.querySelector<HTMLTextAreaElement>('.composer textarea')!;
    expect(defaultInput.value).toBe('Could you explain this more clearly?');
    await act(async()=>{
      defaultInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    });
    expect(state.annotations.annotations.at(-1).text).toBe('Could you explain this more clearly?');
    await dragToReader(1);
    const paneBeforeReload = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    paneBeforeReload.scrollTop = 76;
    paneBeforeReload.dispatchEvent(new Event('scroll'));
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    expect(host.querySelector<HTMLElement>('.answer-document [data-block-type="heading"]')
      ?.style.getPropertyValue('--al-section-color')).toBe(outline()[0].style.getPropertyValue('--al-section-color'));
    const restoredPane = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    expect(restoredPane.textContent).toContain('子章节正文');
    expect(restoredPane.scrollTop).toBe(76);
    await switchLeftView();
    const archiveLink=host.querySelector<HTMLAnchorElement>('.reading-library a[href="/reader/reply-source-doc"]')!;
    expect(archiveLink.getAttribute('draggable')).toBe('true');
    const scrollBeforeLibraryDrop=window.scrollY;
    const dropLibrary=(link:HTMLAnchorElement)=>act(async()=>{
      const libraryTransfer=new DataTransfer();
      const panel=host!.querySelector('.notes-panel')!;
      for (const [target,type] of [[link,'dragstart'],[panel,'dragover'],[panel,'drop']] as const) {
        target.dispatchEvent(Object.defineProperty(new Event(type,{bubbles:true,cancelable:true}),'dataTransfer',{value:libraryTransfer}));
      }
    });
    await dropLibrary(archiveLink);
    const libraryPane=host.querySelector<HTMLElement>('.section-reader-scroll')!;
    expect(libraryPane.textContent).toContain('归档正文');
    expect(libraryPane.scrollTop).toBe(0);
    expect(location.pathname).toBe('/reader/sample');
    expect(window.scrollY).toBe(scrollBeforeLibraryDrop);
    const readerFetch=globalThis.fetch;
    try {
      globalThis.fetch=async(input,init)=>new URL(String(input),location.href).pathname.endsWith('/documents/reply-source-doc')
        ? new Response(JSON.stringify({error:'Unavailable'}),{status:404}) : readerFetch(input,init);
      await dropLibrary(archiveLink);
      expect(libraryPane.textContent).toContain('归档正文');
      expect(host.querySelector('.notes-panel [role=alert]')?.textContent).toContain('Could not open');
      let releaseSlow!:()=>void;
      const slow=new Promise<void>(resolve=>{releaseSlow=resolve;});
      globalThis.fetch=async(input,init)=>{
        if(new URL(String(input),location.href).pathname.endsWith('/documents/sample')) await slow;
        return readerFetch(input,init);
      };
      const sampleLink=host.querySelector<HTMLAnchorElement>('.reading-library a[href="/reader/sample"]')!;
      await dropLibrary(sampleLink);
      await dropLibrary(archiveLink);
      await act(async()=>{releaseSlow();});
      expect(libraryPane.textContent).toContain('归档正文');
    } finally {
      globalThis.fetch=readerFetch;
    }
    libraryPane.scrollTop=42;
    libraryPane.dispatchEvent(new Event('scroll'));
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    const restoredLibraryPane=host.querySelector<HTMLElement>('.section-reader-scroll')!;
    expect(restoredLibraryPane.textContent).toContain('归档正文');
    expect(restoredLibraryPane.scrollTop).toBe(42);
    const graphChapter=host.querySelector<HTMLAnchorElement>('.relation-graph a[href="/reader/parent?reference=graph"]')!;
    const graphReply=host.querySelector<HTMLAnchorElement>('.relation-graph a[href="/reader/legacy-reply?reference=graph"]')!;
    expect(graphChapter.getAttribute('draggable')).toBe('true');
    expect(graphReply.getAttribute('draggable')).toBe('true');
    const scrollBeforeGraphDrop=window.scrollY;
    await dropLibrary(graphChapter);
    expect(restoredLibraryPane.textContent).toContain('父文档原文');
    await dropLibrary(graphReply);
    expect(restoredLibraryPane.textContent).toContain('图谱追问正文');
    expect(location.pathname).toBe('/reader/sample');
    expect(window.scrollY).toBe(scrollBeforeGraphDrop);


    await act(async()=>{
      host!.querySelector<HTMLButtonElement>('[aria-labelledby="section-reader-title"] button')!.click();
    });
    expect(host.querySelector<HTMLElement>('.workspace')!.style.getPropertyValue('--notes-width')).toBe('350px');
    expect(host.querySelector<HTMLElement>('.workspace')!.style.getPropertyValue('--outline-width')).toBe('220px');
    host.querySelector<HTMLDetailsElement>('.settings')!.open = true;
    expect(follow(0).checked).toBe(true);
    expect(follow(1).checked).toBe(false);
    expect(input().value).toBe('#91b4db');
    await act(async()=>{follow(0).click();});
    expect(input().value).toBe('#7799bb');
    expect(input(1).value).toBe('#88aa77');
    expect(document.documentElement.lang).toBe('en');
    expect(themeSelect().value).toBe('dark');
    expect(palette('Mist blue').getAttribute('aria-pressed')).toBe('true');
    expect(replyLanguage().value).toBe('en');
    await setLanguage('zh-CN');
    await act(async()=>{palette('薄荷绿').click();});
    await clickButton('恢复默认');
    expect(input().value).toBe('#d2d7e1');
    expect(input(1).value).toBe('#6ebe9b');
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    expect(outline().map(button=>button.title)).toEqual(['已读 100%', '已读 100%', '已读 0%']);
    expect(window.dispatchEvent(new KeyboardEvent('keydown',{key:'f',metaKey:true,cancelable:true}))).toBe(true);
    state.notation='| Symbol | Meaning |\n| --- | --- |\n| $x$ | input |';
    state.ancestors = [];
    state.sequence = {previous:{id:'chapter-one',title:'Chapter 1'}};
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    const chapterNav = host.querySelector('.chapter-navigation')!;
    expect(chapterNav.querySelector('.chapter-tip')).not.toBeNull();
    expect(chapterNav.querySelector('a')).toBeNull();
    expect(host.querySelector('.answer-document > :first-child.chapter-previous a')?.getAttribute('href')).toBe('/reader/chapter-one');
    await act(async()=>{chapterNav.querySelector<HTMLButtonElement>('button')!.click();});
    expect(chapterNav.querySelector('textarea')).not.toBeNull();
    expect(chapterNav.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    const {eligibleBlocks} = await import('../src/reading.js');
    const article = host.querySelector('.answer-document article[data-doc-text-root]')!;
    const shortcutBlocks = eligibleBlocks(article).filter(block=>state.progress.blocks[block.dataset.blockId!]);
    const firstShortcutId = shortcutBlocks[0].dataset.blockId!;
    const last = shortcutBlocks.at(-1)!.dataset.blockId!;
    let onlyLastVisible = true;
    shortcutBlocks.forEach((block, index)=>{
      block.getBoundingClientRect = () => new DOMRect(0, !onlyLastVisible || index === shortcutBlocks.length - 1 ? 100 : -50, 100, 20);
    });
    const currentBlock = () => article.querySelector<HTMLElement>('[data-reading-current]')?.dataset.blockId;
    const key = (value: string, options: KeyboardEventInit = {}, target: EventTarget = window) =>
      target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...options}));
    const foldOutline = host.querySelector<HTMLButtonElement>('.outline-heading button[aria-expanded="true"]:not(.contents-fold)')!;
    await act(async()=>{foldOutline.click();});
    expect(host.querySelector('.outline-shell')?.getAttribute('data-expanded')).toBe('false');
    await act(async()=>{expect(key('f',{metaKey:true})).toBe(false);});
    const notationSearch = host.querySelector<HTMLInputElement>('.notation-search')!;
    expect(document.activeElement).toBe(notationSearch);
    expect(host.querySelector('.notation-search-key')?.textContent).toBe('⌘F');
    notationSearch.blur();
    window.getSelection()?.removeAllRanges();
    const editor = chapterNav.querySelector('textarea')!;
    (document.activeElement as HTMLElement)?.blur();
    expect(key('j',{},editor)).toBe(true);
    expect(currentBlock()).toBeUndefined();
    await act(async()=>{key('j');});
    expect(currentBlock()).toBe(last);
    const lastProgress = state.progress.blocks[last];
    expect(lastProgress.readRanges).toEqual([[0,lastProgress.textLength]]);
    onlyLastVisible = false;
    await act(async()=>{key('r');key('r');key('r');});
    expect(lastProgress.readRanges).toEqual([]);
    await act(async()=>{key('k');key('n');});
    expect(currentBlock()).toBe(last);
    await act(async()=>{key('R',{shiftKey:true});});
    expect(state.progress.blocks[firstShortcutId].readRanges).toEqual([[0,state.progress.blocks[firstShortcutId].textLength]]);
    expect(lastProgress.readRanges).toEqual([]);
    expect(currentBlock()).toBe(last);
    const clicked = shortcutBlocks.at(-2)!;
    const clickText = (target: Element) => target.dispatchEvent(new MouseEvent('click', {
      bubbles:true, cancelable:true, detail:1,
    }));
    const link = document.createElement('a');
    clicked.append(link);
    await act(async()=>{clickText(link);});
    expect(currentBlock()).toBe(last);
    link.remove();
    const centerToggle = host.querySelector<HTMLInputElement>('.reading-shortcut-menu input[type="checkbox"]')!;
    expect(centerToggle.checked).toBe(false);
    await act(async()=>{clickText(clicked);key('q');});
    const cursorQuestion = host.querySelector<HTMLTextAreaElement>('.selection-composer textarea')!;
    expect(document.activeElement).toBe(cursorQuestion);
    expect(host.querySelector('.selection-composer .note-quote')?.textContent).toContain(clicked.textContent!);
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(cursorQuestion,'保留这条草稿');
      cursorQuestion.dispatchEvent(new Event('input',{bubbles:true}));
      cursorQuestion.blur();
      key('q');
    });
    expect(cursorQuestion.value).toBe('保留这条草稿');
    expect(document.activeElement).toBe(cursorQuestion);
    await act(async()=>{[...host!.querySelectorAll<HTMLButtonElement>('.selection-composer button')].find(b=>b.textContent==='取消')!.click();});
    const formulaBlock = shortcutBlocks.find(block=>block.matches('[data-block-type="math"]') || block.classList.contains('math-block'))!;
    await act(async()=>{clickText(formulaBlock);key('q');});
    expect(host.querySelector('.selection-composer .note-quote .katex')).not.toBeNull();
    await act(async()=>{[...host!.querySelectorAll<HTMLButtonElement>('.selection-composer button')].find(b=>b.textContent==='取消')!.click();});
    await act(async()=>{clickText(shortcutBlocks[0]);key('N',{shiftKey:true});});
    expect(currentBlock()).toBe(firstShortcutId);
    await act(async()=>{clickText(clicked);key('r');clickText(shortcutBlocks.at(-1)!);key('N',{shiftKey:true});});
    expect(currentBlock()).toBe(clicked.dataset.blockId);
    await act(async()=>{key('r');});
    const cursorColor = host.querySelector<HTMLInputElement>('.reading-cursor-color input')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(cursorColor,'#123456');
      cursorColor.dispatchEvent(new Event('change',{bubbles:true}));
    });
    const shell = host.querySelector<HTMLElement>('.answerlens-shell')!;
    expect(shell.style.getPropertyValue('--al-reading-cursor')).toBe('#123456');
    expect(localStorage.getItem('answerlens-reading-cursor-color')).toBe('#123456');
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.reading-cursor-color button')!.click();});
    expect(shell.style.getPropertyValue('--al-reading-cursor')).toBe('');
    expect(localStorage.getItem('answerlens-reading-cursor-color')).toBeNull();

    const originalScrollBy = window.scrollBy;
    const originalRect = clicked.getBoundingClientRect;
    const centerOffsets: number[] = [];
    const headerBottom = Math.max(0, host.querySelector('.app-header')!.getBoundingClientRect().bottom);
    const height = window.innerHeight - headerBottom;
    const upper = headerBottom + height / 3;
    const lower = headerBottom + height * 2 / 3;
    const clickAt = async (midpoint:number) => {
      clicked.getBoundingClientRect = () => new DOMRect(0,midpoint-10,100,20);
      await act(async()=>{clickText(clicked);});
    };
    const scrollBehaviors: ScrollBehavior[] = [];
    window.scrollBy = options => {
      centerOffsets.push((options as ScrollToOptions).top!);
      scrollBehaviors.push((options as ScrollToOptions).behavior!);
    };
    try {
      await clickAt(upper-30);
      expect(centerOffsets).toEqual([]);
      await act(async()=>{centerToggle.click();});
      await clickAt((upper+lower)/2);
      expect(centerOffsets).toEqual([]);
      await clickAt(upper-30);
      await clickAt(lower+40);
      expect(centerOffsets[0]).toBeCloseTo(-30);
      expect(centerOffsets[1]).toBeCloseTo(lower + 40 - upper);
      expect(scrollBehaviors).toEqual(['smooth','smooth']);
      const insetSlider=host!.querySelector<HTMLInputElement>('.reading-cursor-position input')!;
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(insetSlider,'25');
        insetSlider.dispatchEvent(new Event('input',{bubbles:true}));
      });
      expect(localStorage.getItem('answerlens-reading-cursor-inset')).toBe('25');
      const count=centerOffsets.length;
      await clickAt(headerBottom+height*0.7);
      expect(centerOffsets).toHaveLength(count);
      await clickAt(headerBottom+height*0.8);
      expect(centerOffsets.at(-1)).toBeCloseTo(height*0.55);
      await act(async()=>{host!.querySelector<HTMLButtonElement>('.reading-cursor-position button')!.click();});
      expect(localStorage.getItem('answerlens-reading-cursor-inset')).toBeNull();
      expect(localStorage.getItem('answerlens-center-reading-cursor')).toBe('1');
    } finally {
      window.scrollBy = originalScrollBy;
      clicked.getBoundingClientRect = originalRect;
    }
    const clickedId = clicked.dataset.blockId!;
    expect(currentBlock()).toBe(clickedId);
    expect(lastProgress.readRanges).toEqual([]);
    await act(async()=>{key('r');key('j');});
    expect(currentBlock()).toBe(last);
    const clickedProgress = state.progress.blocks[clickedId];
    expect(clickedProgress.readRanges).toEqual([[0,clickedProgress.textLength]]);
    expect(lastProgress.readRanges).toEqual([]);
    const menu = host.querySelector<HTMLDetailsElement>('.reading-shortcut-menu')!;
    menu.open = true;
    const notationBinding=menu.querySelector<HTMLInputElement>('input[aria-label="搜索符号表"]')!;
    await act(async()=>{key('F',{shiftKey:true},notationBinding);});
    expect(host.querySelector('.notation-search-key')?.textContent).toBe('Shift + F');
    await act(async()=>{key('F',{shiftKey:true});});
    expect(document.activeElement).toBe(notationSearch);
    notationSearch.blur();
    const advanceBinding = menu.querySelector<HTMLInputElement>('input[readonly]')!;
    await act(async()=>{key('k',{},advanceBinding);});
    expect(advanceBinding.value).toBe('J');
    expect(menu.querySelector('[role="alert"]')).not.toBeNull();
    await act(async()=>{advanceBinding.focus();key('1',{ctrlKey:true},advanceBinding);});
    expect(menu.querySelector('[role="alert"]')?.textContent).toContain('英文输入');
    expect(document.activeElement).toBe(advanceBinding);
    await act(async()=>{key('m',{},advanceBinding);});
    expect(document.activeElement).not.toBe(advanceBinding);
    expect(menu.querySelector('[role="status"]')?.textContent).toContain('快捷键已保存');
    expect(advanceBinding.value).toBe('M');
    expect(JSON.parse(localStorage.getItem('answerlens-reading-shortcuts')!).advance).toBe('m');
    await act(async()=>{key('j');});
    expect(lastProgress.readRanges).toEqual([]);
    await act(async()=>{key('m');});
    expect(lastProgress.readRanges).toEqual([[0,lastProgress.textLength]]);
    await act(async()=>{menu.querySelector('button')!.click();});
    expect(advanceBinding.value).toBe('J');
    // A diagram can expand after J has already moved the cursor beyond it.
    const finalReadingBlock = shortcutBlocks.at(-1)!;
    const diagram = document.createElement('div');
    diagram.className = 'annotation-exclude';
    diagram.dataset.diagramBlock = 'mermaid';
    const replacedSource = document.createElement('p');
    replacedSource.className = 'diagram-replaced';
    replacedSource.dataset.blockId = 'block-99999';
    replacedSource.textContent = 'Original Mermaid source';
    diagram.dataset.blockId = 'repair-block-99999';
    diagram.getBoundingClientRect = () => new DOMRect(0,window.innerHeight/2,100,200);
    finalReadingBlock.before(replacedSource, diagram);
    const finalRect = finalReadingBlock.getBoundingClientRect;
    const originalCenterScroll = window.scrollBy;
    const recenter: number[] = [];
    window.scrollBy = options => {recenter.push((options as ScrollToOptions).top!);};
    try {
      await act(async()=>{centerToggle.click();clickText(clicked);key('j');});
      expect(diagram.hasAttribute('data-reading-current')).toBe(true);
      expect(recenter[0]).toBeCloseTo(100-headerBottom/2);
      await act(async()=>{key('j');});
      expect(currentBlock()).toBe(last);
      await act(async()=>{key('k');});
      expect(diagram.hasAttribute('data-reading-current')).toBe(true);
      await act(async()=>{centerToggle.click();key('j');});
      expect(currentBlock()).toBe(last);
      expect(state.progress.blocks['block-99999']).toBeUndefined();
      recenter.length = 0;
      finalReadingBlock.getBoundingClientRect = () => new DOMRect(0,window.innerHeight+100,100,20);
      await act(async()=>{key('j');});
      expect(currentBlock()).toBe(last);
      expect(recenter[0]).toBeGreaterThan(0);
    } finally {
      window.scrollBy = originalCenterScroll;
      finalReadingBlock.getBoundingClientRect = finalRect;
      replacedSource.remove();
      diagram.remove();
    }
    const assign = location.assign;
    const destinations: string[] = [];
    location.assign = url => { destinations.push(String(url)); };
    try {
      await act(async()=>{clickText(shortcutBlocks[0]);key('k');key('k');});
      expect(destinations).toEqual(['/reader/chapter-one?chapter-start']);

      state.sequence.next = {id:'chapter-three',title:'Chapter 3'};
      history.replaceState(null, '', '/reader/sample?chapter-start');
      await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
      await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
      expect(location.search).toBe('');
      expect(host.querySelector<HTMLElement>('[data-reading-current]')?.dataset.blockId).toBe(firstShortcutId);

      const nextArticle = host.querySelector('.answer-document article[data-doc-text-root]')!;
      const finalBlock = eligibleBlocks(nextArticle).at(-1)!;
      finalBlock.getBoundingClientRect = () => new DOMRect(0,100,100,20);
      beforeMark = async () => { throw new Error('save failed'); };
      await act(async()=>{clickText(finalBlock);key('j');});
      expect(destinations).toHaveLength(1);
      let releaseSave!: () => void;
      const delayedSave = new Promise<void>(resolve => {releaseSave=resolve;});
      beforeMark = () => delayedSave;
      await act(async()=>{key('j');key('j');});
      expect(destinations).toHaveLength(1);
      await act(async()=>{releaseSave();});
      expect(destinations).toEqual(['/reader/chapter-one?chapter-start','/reader/chapter-three?chapter-start']);
    } finally {
      location.assign = assign;
    }
    state.sequence = {};
    const earlier={id:'reply-source-doc',title:'Earlier',archived:false};
    const later={id:'later-example',title:'Later',archived:false};
    library.documents.push(later,{id:'graph-candidate',title:'Graph candidate',archived:false});
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    const searchBeforeSwitch=host.querySelector<HTMLInputElement>('.notation-search')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(searchBeforeSwitch,'x');
      searchBeforeSwitch.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await switchLeftView();
    expect(host.querySelector('.notation-search')).toBe(searchBeforeSwitch);
    expect(searchBeforeSwitch.value).toBe('x');
    const dispatchDrag=(target:Element,type:string,transfer:DataTransfer)=>target.dispatchEvent(
      Object.defineProperty(new Event(type,{bubbles:true,cancelable:true}),'dataTransfer',{value:transfer}));
    async function linkByDrop(id:string,direction:'previous'|'next') {
      const transfer=new DataTransfer();
      const link=host!.querySelector('.reading-library a[href="/reader/'+id+'"]')!;
      await act(async()=>{dispatchDrag(link,'dragstart',transfer);});
      const zone=host!.querySelector('.chapter-drop-'+direction)!;
      expect(zone).not.toBeNull();
      if(direction==='next' && state.sequence.previous) expect(host!.querySelector('.chapter-drop-previous')).toBeNull();
      await act(async()=>{dispatchDrag(zone,'dragover',transfer);dispatchDrag(zone,'drop',transfer);});
    }
    const originalChapterFetch=globalThis.fetch;
    let rejectLink=true;
    globalThis.fetch=async(input,init)=>{
      if(!new URL(String(input),location.href).pathname.endsWith('/documents/sample/library'))
        return originalChapterFetch(input,init);
      const {direction,targetId,op}=JSON.parse(String(init?.body));
      expect(op).toBe('sequence');
      expect(targetId).toBe(direction==='previous'?earlier.id:later.id);
      if(rejectLink) return new Response(JSON.stringify({error:'前后篇关系不能形成循环'}),{status:400});
      state.sequence[direction]=direction==='previous'?earlier:later;
      return new Response(JSON.stringify({...library,documents:library.documents.map(item=>item.id==='sample'
        ? {...item,previousId:state.sequence.previous?.id,nextId:state.sequence.next?.id} : item)}));
    };
    try {
      await linkByDrop(earlier.id,'previous');
      expect(host.querySelector('.chapter-drop-error')?.textContent).toContain('不能形成循环');
      rejectLink=false;
      await linkByDrop(earlier.id,'previous');
      expect(host.querySelector('.chapter-previous a')?.getAttribute('href')).toBe('/reader/'+earlier.id);
      await linkByDrop(later.id,'next');
      expect(host.querySelector('.chapter-navigation nav a')?.getAttribute('href')).toBe('/reader/'+later.id);
      expect(location.pathname).toBe('/reader/sample');
      await act(async()=>{host!.querySelector<HTMLButtonElement>('.relation-graph .left-view-switch')!.click();});
      const parentNode=host.querySelector<HTMLAnchorElement>('.relation-graph a[href="/reader/parent?reference=graph"]')!;
      const relationReply=host.querySelector<HTMLAnchorElement>('.relation-graph a[href="/reader/legacy-reply?reference=graph"]')!;
      const graphCandidate=host.querySelector<HTMLAnchorElement>('.reading-library a[href="/reader/graph-candidate"]')!;
      const linkRequests: string[]=[];
      globalThis.fetch=async(input,init)=>{
        if(!new URL(String(input),location.href).pathname.endsWith('/documents/parent/library'))
          return originalChapterFetch(input,init);
        linkRequests.push(String(init?.body));
        return new Response(JSON.stringify({...library,documents:library.documents.map(item=>item.id==='sample'
          ? {...item,previousId:earlier.id,nextId:later.id} : item)}));
      };
      const graphTransfer=new DataTransfer();
      await act(async()=>{dispatchDrag(graphCandidate,'dragstart',graphTransfer);});
      expect(parentNode.previousElementSibling?.classList.contains('chapter-drop-previous')).toBe(false);
      expect(relationReply.nextElementSibling?.classList.contains('chapter-drop-next')).toBe(false);
      const graphDrop=parentNode.nextElementSibling!;
      expect(graphDrop.classList.contains('chapter-drop-next')).toBe(true);
      expect(graphDrop.textContent).toContain('另一篇');
      const graphDropScroll=window.scrollY;
      await act(async()=>{dispatchDrag(graphDrop,'dragover',graphTransfer);dispatchDrag(graphDrop,'drop',graphTransfer);});
      expect(linkRequests.map(request=>JSON.parse(request))).toEqual([{op:'sequence',direction:'next',targetId:'graph-candidate'}]);
      expect(window.scrollY).toBe(graphDropScroll);
      expect(location.pathname).toBe('/reader/sample');
      async function dropOnBody(source:Element) {
        const documentBody=host!.querySelector('.answer-document article')!;
        const payload=new DataTransfer();
        await act(async()=>{dispatchDrag(source,'dragstart',payload);});
        await act(async()=>{
          expect(dispatchDrag(documentBody,'dragover',payload)).toBe(false);
          expect(dispatchDrag(documentBody,'drop',payload)).toBe(false);
        });
      }
      const readPaths:string[]=[];
      location.assign=url=>{readPaths.push(String(url));};
      try {
        await dropOnBody(graphCandidate);
        await dropOnBody(parentNode);
        await dropOnBody(host.querySelector('.reading-library a[href="/reader/sample"]')!);
        const transfers=readPaths.map(path=>{
          const url=new URL(path,location.href);
          const storageKey='answerlens-pane-transfer:'+url.searchParams.get('pane-transfer');
          const transfer=JSON.parse(sessionStorage.getItem(storageKey)!);
          sessionStorage.removeItem(storageKey);
          return {path:url.pathname,transfer};
        });
        expect(transfers).toEqual([
          {path:'/reader/graph-candidate',transfer:{destination:'graph-candidate',pane:{kind:'notes'}}},
          {path:'/reader/parent',transfer:{destination:'parent',pane:{kind:'notes'}}},
        ]);
        await switchLeftView();
        const tocEntry=outline()[0];
        const heading=host.querySelector<HTMLElement>('[data-block-type="heading"]')!;
        const scrollOptions:ScrollIntoViewOptions[]=[];
        heading.scrollIntoView=options=>{scrollOptions.push(options as ScrollIntoViewOptions);};
        await act(async()=>{tocEntry.click();});
        await dropOnBody(tocEntry);
        expect(scrollOptions).toEqual([{block:'start'},{block:'start'}]);
        const transferKey='answerlens-pane-transfer:restore-test';
        sessionStorage.setItem(transferKey,JSON.stringify({destination:'sample',pane:{
          kind:'section',sourceId:'parent',headingId:'parent',top:37,
        }}));
        history.replaceState(null,'','/reader/sample?pane-transfer=restore-test');
        await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
        const carriedPane=host.querySelector<HTMLElement>('.section-reader-scroll')!;
        expect(carriedPane.textContent).toContain('父文档原文');
        expect(carriedPane.scrollTop).toBe(37);
        expect(location.search).toBe('');
        const replyNode=host.querySelector<HTMLAnchorElement>('.relation-graph a[href="/reader/legacy-reply?reference=graph"]')!;
        await dropOnBody(replyNode);
        const nextTransferKey='answerlens-pane-transfer:'+new URL(readPaths.at(-1)!,location.href).searchParams.get('pane-transfer');
        expect(JSON.parse(sessionStorage.getItem(nextTransferKey)!).pane).toEqual({
          kind:'section',sourceId:'parent',headingId:'parent',top:37,
        });
        sessionStorage.removeItem(nextTransferKey);
        await act(async()=>{
          host!.querySelector<HTMLButtonElement>('[aria-labelledby="section-reader-title"] button')!.click();
        });
        expect(host.querySelector('.section-reader-scroll')).toBeNull();
        expect(host.querySelector('.notes-overview')?.hasAttribute('hidden')).toBe(false);
        async function restoreTransfer(pane:object) {
          sessionStorage.setItem(transferKey,JSON.stringify({destination:'sample',pane}));
          history.replaceState(null,'','/reader/sample?pane-transfer=restore-test');
          await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
        }
        await restoreTransfer({kind:'reply',sourceId:'sample',replyId:'reply-1',top:29});
        const retainedReply=host.querySelector<HTMLElement>('.reply-reader-scroll')!;
        expect(retainedReply.textContent).toContain('这是回复正文。');
        expect(retainedReply.scrollTop).toBe(29);
        await restoreTransfer({kind:'reply',sourceId:'sample',replyId:'missing',top:29});
        expect(host.querySelector('.notes-panel [role=alert]')?.textContent).toContain('无法恢复右栏预览');
        expect(host.querySelector('.notes-overview')?.hasAttribute('hidden')).toBe(false);


      } finally {
        location.assign=assign;
      }


    } finally {
      globalThis.fetch=originalChapterFetch;
    }
  } finally {(globalThis as any).Highlight=oldHighlight;Object.defineProperty(globalThis,'CSS',{configurable:true,value:oldCSS});}
});

test.skipIf(!hasDom)('notation search filters LaTeX and meanings within one document', async () => {
  const {RelationshipGraph}=await import('../src/RelationshipGraph');
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  const notation=String.raw`| Symbol | Meaning |
| --- | --- |
| $\alpha_i$ | first |
| $\Alpha$ | ${'大写符号'} |
| $x_i$ | subscript |
| $a\|b$ | escaped pipe |
| $z$ | mentions \alpha in the meaning |`;
  globalThis.fetch=async()=>new Response(JSON.stringify({nodes:[],edges:[]}));
  const render=(id:string)=>act(async()=>{root!.render(
    <RelationshipGraph key={id} id={id} notation={notation} english fill revision={null} library={null}/>
  );});
  await render('notation-search-first');
  const input=()=>host!.querySelector<HTMLInputElement>('input[type=search]')!;
  const meanings=()=>[...host!.querySelectorAll('.notation-table tbody tr')].map(row=>row.lastElementChild?.textContent);
  const search=(value:string)=>act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);
    input().dispatchEvent(new Event('input',{bubbles:true}));
  });
  expect(meanings()).toHaveLength(5);
  await search(String.raw`  $$\alpha_i$$  `);
  expect(meanings()).toEqual(['first']);
  await search('_i');
  expect(meanings()).toEqual(['first','subscript']);
  await search(String.raw`a\|b`);
  expect(meanings()).toEqual(['escaped pipe']);
  await search(String.raw`\alpha`);
  expect(meanings()).toEqual(['first','mentions \\alpha in the meaning']);
  await search('FIRST');
  expect(meanings()).toEqual(['first']);
  await search('大写');
  expect(meanings()).toEqual(['大写符号']);
  await search(String.raw`\alpha`);
  const switchView=()=>act(async()=>{host!.querySelector<HTMLButtonElement>('.left-view-switch')!.click();});
  await switchView();
  expect(input()).toBeNull();
  await switchView();
  expect(input().value).toBe(String.raw`\alpha`);
  await search('missing');
  expect(host.querySelector('[role=status]')?.textContent).toBe('No matching entries');
  await act(async()=>{input().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
  expect(meanings()).toHaveLength(5);
  await search('missing');
  await render('notation-search-second');
  expect(input().value).toBe('');
  expect(meanings()).toHaveLength(5);
});

test.skipIf(!hasDom)('reader tips rotate on open and localize without advancing', async () => {
  const {ReadingTip}=await import('../src/ReadingTip');
  const {defaultReadingKeys}=await import('../src/useReading');
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  const key='answerlens-next-reading-tip';
  const old=localStorage.getItem(key);
  const clipboard=Object.getOwnPropertyDescriptor(navigator,'clipboard');
  const copied: string[]=[];
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied.push(text);}}});
  const render=(id:string,english:boolean)=>act(async()=>{
    root!.render(<ReadingTip key={id} english={english} keys={{...defaultReadingKeys,advance:'m'}}/>);
  });
  try {
    localStorage.removeItem(key);
    await render('first',false);
    expect(host.textContent).toContain('按 M');
    expect(localStorage.getItem(key)).toBe('1');
    await render('first',true);
    expect(host.textContent).toContain('Press M');
    expect(localStorage.getItem(key)).toBe('1');
    await render('second',true);
    expect(host.textContent).toContain('Press N');
    localStorage.setItem(key,'14');
    await render('last',false);
    const copy=()=>act(async()=>{host!.querySelector('button')!.click();});
    await copy();
    expect(copied[0]).toContain('请用 Markdown');
    await render('last',true);
    await copy();
    expect(copied[1]).toContain('Answer in Markdown');
    for(const prompt of copied) {
      expect(prompt).toContain('### Notation Table');
      expect(prompt).toContain('\\[…\\]');
      expect(prompt).toContain('\\(…\\)');
      expect(prompt).not.toContain('$$…$$');
      expect(prompt).toContain('[[ANSWERLENS-MERMAID]]');
      expect(prompt).toContain('\\tag{3.2}');
    }
    await render('wrapped',true);
    expect(host.textContent).toContain('Press M');
  } finally {
    if(old===null) localStorage.removeItem(key);
    else localStorage.setItem(key,old);
    if(clipboard) Object.defineProperty(navigator,'clipboard',clipboard);
    else Reflect.deleteProperty(navigator,'clipboard');
  }
});

test.skipIf(!hasDom)('right-pane Markdown renders Mermaid diagrams and keeps ordinary code', async () => {
  const {ReadingPane}=await import('../src/ReadingPane');
  const {installInertDiagramSvgParser}=await import('../../../packages/ui/test-setup/diagramSvg');
  const restoreParser=installInertDiagramSvgParser();
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  const markdown=['```mermaid','flowchart LR','A --> B','```','','```text','plain code','```'].join('\n');
  try {
    await act(async()=>{root!.render(<ReadingPane title="Preview" titleId="diagram-preview" english close={()=>{}} source={{id:'diagram',markdown}}/>);});
    for (let attempt=0; attempt<20 && !host.querySelector('[data-diagram-block="mermaid"] svg rect'); attempt++) {
      await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
    }
    expect(host.querySelector('.linked-reply-body [data-diagram-block="mermaid"] svg rect')).not.toBeNull();
    expect(host.querySelector('.linked-reply-body pre')?.textContent).toContain('plain code');
  } finally {
    restoreParser();
  }
});

test.skipIf(!hasDom)('legacy shortcuts keep custom bindings on upgrade', async () => {
  const {loadReadingKeys,readingKeysStorage}=await import('../src/useReading');
  const old=localStorage.getItem(readingKeysStorage);
  try {
    localStorage.setItem(readingKeysStorage,JSON.stringify({advance:'q',previous:'k',toggle:'r',nextUnread:'n',markEarlier:'shift+r'}));
    expect(loadReadingKeys()).toMatchObject({advance:'q',ask:'shift+q',notationSearch:'meta+f',previousUnread:'shift+n',askDocument:'g'});
  } finally {
    if (old === null) localStorage.removeItem(readingKeysStorage);
    else localStorage.setItem(readingKeysStorage,old);
  }
});


test.skipIf(!hasDom)('automatic reading accumulates across multiple visible blocks and restores its own progress', async () => {
  const {useReadingEstimate}=await import('../src/useReadingEstimate');
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  let now=0;
  let focused=true;
  let sample:()=>void=()=>{};
  const clock=spyOn(performance,'now').mockImplementation(()=>now);
  const focus=spyOn(document,'hasFocus').mockImplementation(()=>focused);
  const interval=spyOn(window,'setInterval').mockImplementation(callback=>{
    sample=callback as ()=>void;
    return 1;
  });
  const clear=spyOn(window,'clearInterval').mockImplementation(()=>{});
  const storageKey=(hash:string)=>'answerlens-reading-heat:'+JSON.stringify(['estimate-test',hash]);
  function Harness({automatic,hash,seconds,top}:{automatic:boolean;hash:string;seconds:number;top:number}) {
    const main=React.useRef<HTMLElement>(null);
    const {ratios,interrupt}=useReadingEstimate(main,'estimate-test',hash,{automatic,top,bottom:70,seconds});
    const position=(fraction:number)=>(node:HTMLElement|null)=>{
      if(node) node.getBoundingClientRect=()=>new DOMRect(0,window.innerHeight*fraction,100,20);
    };
    return <main ref={main}><button onClick={interrupt}>Jump</button><article data-doc-text-root="">
      <p data-block-id="block-0" ref={position(.46)}>Paragraph.</p>
      <div className="math-block" data-block-id="block-1" ref={position(.56)}>Formula</div>
      <p data-block-id="block-2" ref={position(.05)}>Outside.</p>
      <div data-block-id="block-3" data-rich-list-kind="ul" ref={position(.47)}>Bullet point.</div>
      <div data-block-id="block-4" ref={position(.59)}>
        <div><table><tbody><tr><td>Table content.</td></tr></tbody></table></div>
      </div>
    </article><output>{JSON.stringify([...ratios])}</output></main>;
  }
  const render=(automatic:boolean,hash='one',seconds=2,top=30)=>act(async()=>{
    root!.render(<Harness automatic={automatic} hash={hash} seconds={seconds} top={top}/>);
  });
  const tick=(steps:number)=>act(async()=>{for(let i=0;i<steps;i++){now+=250;sample();}});
  const ratios=()=>Object.fromEntries(JSON.parse(host!.querySelector('output')!.textContent!));
  try {
    await render(false);
    expect(ratios()).toEqual({});
    await render(true);
    window.dispatchEvent(new Event('scroll'));
    await tick(1);
    expect(ratios()).toEqual({});
    await tick(3);
    expect(ratios()['block-0']).toBeGreaterThan(0);
    expect(ratios()['block-1']).toBe(ratios()['block-0']);
    expect(ratios()['block-3']).toBe(ratios()['block-0']);
    expect(ratios()['block-4']).toBe(ratios()['block-0']);
    expect(ratios()['block-2']).toBeUndefined();
    const before=ratios();
    await act(async()=>{host!.querySelector('button')!.click();});
    await tick(1);
    expect(ratios()).toEqual(before);
    focused=false;
    window.dispatchEvent(new Event('blur'));
    await tick(18);
    expect(ratios()).toEqual(before);
    focused=true;
    window.dispatchEvent(new Event('focus'));
    await tick(12);
    expect(ratios()['block-0']).toBe(1);
    await render(true,'one',20,52);
    expect(ratios()['block-0']).toBeLessThan(1);
    const earlier=ratios();
    await tick(4);
    expect(ratios()['block-0']).toBe(earlier['block-0']);
    expect(ratios()['block-1']).toBeGreaterThan(earlier['block-1']);
    await render(false);
    expect(ratios()).toEqual({});
    await render(true,'one',20);
    expect(ratios()['block-0']).toBe(earlier['block-0']);
    await render(true,'two');
    expect(ratios()).toEqual({});
  } finally {
    await act(async()=>{root!.unmount();root=null;});
    clock.mockRestore();
    focus.mockRestore();
    interval.mockRestore();
    clear.mockRestore();
    localStorage.removeItem(storageKey('one'));
    localStorage.removeItem(storageKey('two'));
  }
});

test.skipIf(!hasDom)('local desktop defaults fill missing settings without overwriting explicit settings', async()=>{
  const {readingPreference}=await import('../src/preferences');
  const scope=globalThis as typeof globalThis & {__answerlensLocalDefaults?:Record<string,string>};
  const key='answerlens-prompt-language';
  const previous=localStorage.getItem(key);
  try {
    scope.__answerlensLocalDefaults={[key]:'en'};
    localStorage.removeItem(key);
    expect(readingPreference(key)).toBe('en');
    localStorage.setItem(key,'zh-CN');
    expect(readingPreference(key)).toBe('zh-CN');
  } finally {
    delete scope.__answerlensLocalDefaults;
    if (previous===null) localStorage.removeItem(key);
    else localStorage.setItem(key,previous);
  }
});

test.skipIf(!hasDom)('graph links open and preserve the graph on the destination', async () => {
  const {RelationshipGraph}=await import('../src/RelationshipGraph');
  const path=location.href;
  const notation='| Symbol | Meaning |\n| --- | --- |\n| x | value |';
  const id='graph-navigation-target', key='answerlens-reference:'+id;
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  globalThis.fetch=async()=>new Response(JSON.stringify({
    nodes:[{id,title:'Target'},{id:'next-doc',title:'Next'}],
    edges:[{from:id,to:'next-doc',kind:'sequence'}],
  }));
  const render=(instance:number,table?:string)=>act(async()=>{root!.render(
    <RelationshipGraph key={instance} id={id} notation={table} english fill revision={null} library={null}/>
  );});
  try {
    localStorage.setItem(key,'notation');
    localStorage.setItem(key+':open','closed');
    history.replaceState(null,'','/reader/'+id+'?reference=graph&keep=1#section');
    await render(1,notation);
    expect(host.querySelector('[aria-current=page]')?.textContent).toBe('Target');
    expect(host.querySelector('a[href="/reader/next-doc?reference=graph"]')).not.toBeNull();
    expect(location.search+location.hash).toBe('?keep=1#section');
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.left-view-switch')!.click();});
    await render(2,notation);
    expect(host.querySelector('.notation-table')).not.toBeNull();
    history.replaceState(null,'','/reader/'+id+'?reference=graph');
    await render(3);
    expect(host.querySelector('[aria-current=page]')?.textContent).toBe('Target');
  } finally {
    history.replaceState(null,'',path);
    localStorage.removeItem(key);
    localStorage.removeItem(key+':open');
  }
});

test.skipIf(!hasDom)('library remembers relationship view and displays ordered expandable groups',async()=>{
  const {LibraryWorkspace}=await import('../src/LibraryWorkspace');
  const storageKey='al-library-view',old=localStorage.getItem(storageKey);
  localStorage.removeItem(storageKey);
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  const docs=[{id:'first',title:'First'},{id:'last',title:'Last'},{id:'solo',title:'Solo'}];
  globalThis.fetch=async()=>new Response(JSON.stringify({groups:[
    {related:true,rows:[{...docs[0],depth:0},{id:'reply',title:'Reply',depth:1},{...docs[1],depth:0}]},
    {related:false,rows:[{...docs[2],depth:0}]},
  ]}));
  const render=(key:number)=>act(async()=>{root!.render(<LibraryWorkspace key={key} t={text=>text}
    documents={docs} folders={[]} onChange={()=>{}}/>);});
  try {
    await render(1);
    const button=[...host.querySelectorAll('nav button')].find(item=>item.textContent==='按关系查看') as HTMLButtonElement;
    await act(async()=>{button.click();});
    const details=host.querySelector<HTMLDetailsElement>('.library-relationships details')!;
    expect(details.open).toBe(true);
    expect([...details.querySelectorAll('a')].map(link=>link.textContent)).toEqual(['First','Reply','Last']);
    details.open=false;
    expect(details.open).toBe(false);
    expect(host.querySelector('.library-relationships section a')?.textContent).toBe('Solo');
    await render(2);
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('按关系查看');
  } finally {
    if (old===null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey,old);
  }
});

test.skipIf(!hasDom)('GPT instructions copy only the selected formatting rules',async()=>{
  const {GlobalPromptMenu}=await import('../src/GlobalPromptMenu');
  const original=Object.getOwnPropertyDescriptor(navigator,'clipboard');
  const copied:string[]=[];
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied.push(text);}}});
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  try {
    await act(async()=>{root!.render(<GlobalPromptMenu english/>);});
    await act(async()=>{host!.querySelector('summary')!.click();});
    const choices=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    const button=host.querySelector<HTMLButtonElement>('button')!;
    await act(async()=>{choices[0].click();choices[1].click();});
    await act(async()=>{button.click();});
    expect(copied[0]).toContain('[[ANSWERLENS-MERMAID]]');
    expect(copied[0]).not.toContain('Notation Table');
    expect(copied[0]).not.toContain('Eq. (3.2)');
    expect(host.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(copied[0]);
    await act(async()=>{choices[2].click();});
    expect(button.disabled).toBe(true);
  } finally {
    if (original) Object.defineProperty(navigator,'clipboard',original);
    else Reflect.deleteProperty(navigator,'clipboard');
  }
});

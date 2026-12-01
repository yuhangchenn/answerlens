import {translate} from '../src/i18n';
import {afterEach,expect,test} from 'bun:test';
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
    replies:[{id:'reply-1',questionId:'note-1',title:'示例回复',body:'这是回复正文。'},
      {id:'reply-2',questionId:'note-1',title:'第二条回复',body:'另一条回复正文。'}],
    progress:{version:2,documentHash:'a'.repeat(64),blocks:{},legacyReadBlocks:[]}};
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied.push(text);}}});
  const library = {documents:[{id:'sample',title:state.title,archived:false},{id:'reply-source-doc',title:'回复归档',archived:false,readPercent:50}],folders:[]};
  globalThis.fetch=(async(input:any,init:any)=>{
    const url=new URL(String(input),location.href);calls.push({url:url.pathname,method:init?.method||'GET'});
    let result:any={};
    if(url.pathname==='/api/reader/documents')result=library;
    else if(url.pathname.endsWith('/reply-source-doc/library')) {
      const action=JSON.parse(init.body);
      if(action.op==='archive') library.documents[1].archived=action.archived;
      result=library;
    }
    else if (url.pathname.endsWith('/documents/parent') || url.pathname.endsWith('/documents/grandparent')) {
      const id = url.pathname.split('/').at(-1);
      result = {id,title:id === 'parent' ? '父文档' : '上层文档',markdown:'## 父文档原文',documentHash:id};
    }
    else if(url.pathname.endsWith('/reply-source-doc')) result={markdown:'## [AL:sample:note-1] 归档回复\n\n归档正文'};
    else if(url.pathname.endsWith('/progress')) {
      const data=JSON.parse(init.body);
      for(const meta of data.descriptors||[])state.progress.blocks[meta.blockId] ||= {...meta,readRanges:[]};
      if(data.op==='mark')for(const change of data.changes) {
        const block=state.progress.blocks[change.blockId];block.readRanges=updateRanges(block.readRanges,change.start,change.end,data.isRead);
      }
      result=state.progress;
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
    const questionAnchor = host.querySelector<HTMLElement>(
      '.answer-document [data-bind-id="note-1"], .answer-document [data-highlight-id="note-1"]',
    ) ?? host.querySelector<HTMLElement>('.answer-document [data-block-id="block-1"]')!;
    const jumps: ScrollIntoViewOptions[] = [];
    questionAnchor.scrollIntoView = options => {
      if (options && typeof options !== 'boolean') jumps.push(options);
    };
    await act(async()=>{firstReply.click();});
    expect(jumps).toHaveLength(1);
    expect(jumps[0].block).toBe('center');
    expect(overview().hidden).toBe(true);
    expect(replyReader()?.querySelector('.linked-reply-body')?.textContent).toContain('这是回复正文。');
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
      await act(async()=>{leftShell!.querySelector<HTMLButtonElement>('.left-view-switch')!.click();});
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
    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[aria-labelledby="section-reader-title"] button')!.click();
    });
    expect(host.querySelector('.section-reader-scroll')).toBeNull();
    expect(window.scrollY).toBe(originalPageScroll);
    const headings = [...host.querySelectorAll<HTMLElement>('.answer-document [data-block-type="heading"]')];
    const outlineList = host.querySelector<HTMLElement>('.outline-scroll')!;
    const activeOutline = () => outline().findIndex(item => item.getAttribute('aria-current') === 'location');
    const originals = headings.map(heading => heading.getBoundingClientRect);
    const listRect = outlineList.getBoundingClientRect;
    const childRect = outline()[1].getBoundingClientRect;
    const simulateScroll = async (top: number) => {
      headings.forEach((heading, index) => {
        heading.getBoundingClientRect = () => new DOMRect(0, top + index * 200, 100, 20);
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
      await simulateScroll(-100);
      expect(activeOutline()).toBe(0);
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
    expect(formula.querySelector('.frac-line')).not.toBeNull();
    expect(formula.querySelector('.fbox')).not.toBeNull();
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
    expect(outline()[1].title).toBe('已读 0%');
    await dragToReader(1);
    const preview = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    preview.scrollTop = 45;
    const questionPageTop = window.scrollY;
    const addQuestion=[...document.querySelectorAll('button')].find(b=>b.textContent==='添加疑问')!;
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
    const copy=[...host.querySelectorAll('button')].find(b=>b.textContent==='复制疑问给 ChatGPT')!;
    const copyWithDetail = async (label = '标准') => {
      await act(async()=>{copy.click();});
      const options = [...host!.querySelectorAll<HTMLButtonElement>('.answer-detail-picker button')];
      expect(copy.hidden).toBe(true);
      expect(document.activeElement).toBe(options[2]);
      expect(options.map(button=>button.textContent)).toEqual(['极简','简要','标准','详细','深入']);
      await act(async()=>{options.find(button=>button.textContent===label)!.click();});
      expect(copy.hidden).toBe(false);
      expect(host!.querySelector('.answer-detail-picker')).toBeNull();
    };
    expect(copy.disabled).toBe(true);
    const checkboxes = [...host.querySelectorAll<HTMLInputElement>('.notes-list input[type="checkbox"]')];
    const firstCard = checkboxes[0].closest<HTMLElement>('.note-card')!;
    await act(async()=>{firstCard.click();});
    expect(checkboxes[0].checked).toBe(true);
    await act(async()=>{firstCard.click();});
    expect(checkboxes[0].checked).toBe(true);
    await act(async()=>{copy.click();});
    await act(async()=>{document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
    expect(copy.hidden).toBe(false);
    expect(document.activeElement).toBe(copy);
    expect(copied).toHaveLength(0);
    await copyWithDetail('极简');
    expect(copied[0]).toContain('每问用一两句话');
    expect(copied[0]).toContain('请用中文回答每道问题。');
    expect(copied[0]).toContain('[AL:sample:note-1]');
    expect(copied[0]).toContain('$j$');
    expect(copied[0]).toContain('\\frac{M}{\\varepsilon}');
    expect(copied).toHaveLength(1);expect(copied[0]).toContain('原来保存的疑问');expect(copied[0]).not.toContain('这个词为什么这样用？');
    expect(state.annotations.annotations[0].copiedToChatGPT).toBe(true);
    expect(state.annotations.annotations[1].copiedToChatGPT).not.toBe(true);
    const edit=[...host.querySelectorAll('button')].find(b=>b.textContent==='编辑')!;
    await act(async()=>{edit.click();});
    const textarea=host.querySelector('.composer textarea') as HTMLTextAreaElement;
    expect(host.querySelectorAll('.composer .note-quote .katex')).toHaveLength(2);
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(textarea,'改过的阅读疑问');textarea.dispatchEvent(new Event('input',{bubbles:true}));});
    const save=[...host.querySelectorAll('button')].find(b=>b.textContent==='保存疑问')!;
    await act(async()=>{save.click();await new Promise(r=>setTimeout(r,0));});
    expect(host.querySelector('.note-card')?.textContent).toContain('改过的阅读疑问');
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
    const selectAll=[...host.querySelectorAll('button')].find(b=>b.textContent==='全选')!;
    await act(async()=>{selectAll.click();});
    await copyWithDetail();
    expect(copied.at(-1)).toContain('这个词为什么这样用？');
    const clear=[...host.querySelectorAll('button')].find(b=>b.textContent==='清空')!;
    await act(async()=>{clear.click();});
    expect(copy.disabled).toBe(true);
    await act(async()=>{checkboxes[0].click();});
    navigator.clipboard.writeText=async()=>{throw new Error('denied');};
    await copyWithDetail();
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="手动复制疑问"]')?.value).toContain('改过的阅读疑问');
    await act(async()=>{[...host!.querySelectorAll('button')].find(button=>button.textContent==='导入回复')!.click();});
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
    window.confirm=()=>true;
    const remove=[...host.querySelectorAll('button')].find(b=>b.textContent==='删除')!;
    await act(async()=>{remove.click();await new Promise(r=>setTimeout(r,0));});
    expect(host.querySelectorAll('.note-card')).toHaveLength(1);expect(state.annotations.annotations).toHaveLength(1);expect(copy.disabled).toBe(true);
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-read')!.click();});
    expect(formula.hasAttribute('data-answerlens-math-unread')).toBe(false);
    expect(sectionActions()).toEqual(['heading-unread']);
    formula.classList.add('annotation-highlight', 'math-block-annotation', 'comment');
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-unread')!.click();});
    expect(sectionActions()).toEqual(['heading-read']);
    expect(formula.hasAttribute('data-answerlens-math-unread')).toBe(true);
    formula.classList.remove('annotation-highlight', 'math-block-annotation', 'comment');
    expect(outline().map(button=>button.title)).toEqual(['已读 0%', '已读 0%', '已读 0%']);
    await act(async()=>{host!.querySelector<HTMLButtonElement>('.heading-read')!.click();});
    expect(outline().map(button=>button.title)).toEqual(['已读 100%', '已读 100%', '已读 0%']);
    const clickButton = async (text: string) => {
      await act(async()=>{[...host!.querySelectorAll('button')].find(button=>button.textContent===text)!.click();});
    };
    const input = (index = 0) => host!.querySelectorAll<HTMLInputElement>('input[type="color"]')[index];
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
    expect(host.querySelector('.progress-card h2')?.textContent).toBe('Reading progress');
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
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),'#7799bb');
      input().dispatchEvent(new Event('input',{bubbles:true}));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(1),'#88aa77');
      input(1).dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(document.documentElement.style.getPropertyValue('--al-unread')).toBe('#7799bb');
    const palette = (name: string) => [...host!.querySelectorAll<HTMLButtonElement>('.accent-palettes button')].find(button=>button.textContent===name)!;
    expect(palette('沙漠金').getAttribute('aria-pressed')).toBe('true');
    await act(async()=>{palette('雾蓝').click();});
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
    const globalQuestion = [...host.querySelectorAll('button')].find(button=>button.textContent===translate('en','＋ 整体疑问'))!;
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
    const restoredPane = host.querySelector<HTMLElement>('.section-reader-scroll')!;
    expect(restoredPane.textContent).toContain('子章节正文');
    expect(restoredPane.scrollTop).toBe(76);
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
    await clickButton('恢复默认');
    expect(input().value).toBe('#c8b185');
    expect(input(1).value).toBe('#d5d9e0');
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,200));});
    expect(outline().map(button=>button.title)).toEqual(['已读 100%', '已读 100%', '已读 0%']);
    state.ancestors = [];
    state.sequence = {previous:{id:'chapter-one',title:'Chapter 1'}};
    await act(async()=>{root!.unmount();root=createRoot(host!);root.render(<App/>);});
    const chapterNav = host.querySelector('.chapter-navigation')!;
    expect(chapterNav.querySelector('a')?.getAttribute('href')).toBe('/reader/chapter-one');
    await act(async()=>{chapterNav.querySelector<HTMLButtonElement>('button')!.click();});
    expect(chapterNav.querySelector('textarea')).not.toBeNull();
    expect(chapterNav.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  } finally {(globalThis as any).Highlight=oldHighlight;Object.defineProperty(globalThis,'CSS',{configurable:true,value:oldCSS});}
});

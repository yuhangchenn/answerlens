import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReaderError } from './store';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function connect(address: string, signal: AbortSignal) {
  const socket = new WebSocket(address);
  let sequence = 0;
  const pending = new Map<number, {resolve:(value:any)=>void;reject:(error:Error)=>void}>();
  const open = new Promise<void>((resolve,reject)=>{
    socket.addEventListener('open',()=>resolve(),{once:true});
    socket.addEventListener('error',()=>reject(new Error('Chrome connection failed')),{once:true});
    socket.addEventListener('close',()=>reject(new Error('Chrome connection closed')),{once:true});
  });
  socket.addEventListener('message',event=>{
    const {id,result,error}=JSON.parse(String(event.data));
    const request=pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
  });
  socket.addEventListener('close',()=>{
    for (const request of pending.values()) request.reject(new Error('Chrome connection closed'));
    pending.clear();
  });
  signal.addEventListener('abort',()=>socket.close(),{once:true});
  return {
    close:()=>socket.close(),
    async send(method:string,params:Record<string,unknown>={}) {
      await open;
      signal.throwIfAborted();
      const id=++sequence;
      return new Promise<any>((resolve,reject)=>{
        pending.set(id,{resolve,reject});
        socket.send(JSON.stringify({id,method,params}));
      });
    },
  };
}

export async function exportPdf(url: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!existsSync(chrome)) throw new ReaderError(503, 'Google Chrome is required to export PDFs');
  const directory = await mkdtemp(join(tmpdir(), 'answerlens-pdf-'));
  const signal=AbortSignal.timeout(30000);
  const process=Bun.spawn([chrome,'--headless','--disable-gpu','--disable-background-networking',
    '--no-first-run','--remote-debugging-port=0','--user-data-dir='+directory,'about:blank'],
    {stdout:'ignore',stderr:'ignore',signal});
  let page: ReturnType<typeof connect> | undefined;
  try {
    let port='';
    while (!port) {
      signal.throwIfAborted();
      if (process.exitCode!==null) throw new Error('Chrome exited before startup');
      port=(await readFile(join(directory,'DevToolsActivePort'),'utf8').catch(()=>'' )).split('\n')[0];
      if (!port) await Bun.sleep(50);
    }
    const targets=await fetch(`http://127.0.0.1:${port}/json/list`,{signal}).then(response=>response.json()) as {type:string;webSocketDebuggerUrl:string}[];
    const target=targets.find(item=>item.type==='page');
    if (!target) throw new Error('Chrome print tab is unavailable');
    page=connect(target.webSocketDebuggerUrl,signal);
    const navigation=await page.send('Page.navigate',{url});
    if (navigation.errorText) throw new Error(navigation.errorText);
    const diagramDeadline=Date.now()+8000;
    const ready=`document.readyState === 'complete'
      && !!document.querySelector('.pdf-answer h1')
      && [...document.querySelectorAll('.pdf-answer img')].every(image => image.complete)
      && [...document.querySelectorAll('.pdf-answer [data-math-tex]')].every(
        math => math.querySelector('.katex, .katex-error'))
      && (Date.now() >= ${diagramDeadline} || [...document.querySelectorAll('.pdf-answer [data-diagram-block]')].every(
        diagram => diagram.querySelector('[data-diagram-svg] > svg, [data-diagram-fallback] pre')))
      && document.fonts.status === 'loaded'`;
    while (true) {
      const {result}=await page.send('Runtime.evaluate',{expression:ready});
      if (result.value) break;
      await Bun.sleep(100);
    }
    const {data}=await page.send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true});
    return Uint8Array.from(Buffer.from(data,'base64'));
  } catch (error) {
    console.error('[AnswerLens PDF]',error instanceof Error ? error.message : error);
    throw new ReaderError(503,'PDF generation failed or timed out');
  } finally {
    page?.close();
    if (process.exitCode===null) process.kill();
    await process.exited;
    await rm(directory,{recursive:true,force:true});
  }
}

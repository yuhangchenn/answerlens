import {exportPdf} from './pdf';
import {version} from '../package.json';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { ReaderStore, ReaderError, atomicJson } from './store';

export function runtimeKey(store: ReaderStore) {
  mkdirSync(store.stateRoot,{recursive:true,mode:0o700});
  const file=join(store.stateRoot,'runtime.json');
  if (existsSync(file)) {
    const saved=JSON.parse(readFileSync(file,'utf8'));
    if (typeof saved.key==='string' && saved.key.length>=32) return saved.key;
  }
  const key=randomBytes(32).toString('hex');atomicJson(file,{key});chmodSync(file,0o600);return key;
}
const equal=(a:string,b:string)=>{const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length && timingSafeEqual(left,right);};
export function createReaderServer(options:{store:ReaderStore;html:string;port?:number;key?:string;idleMs?:number;desktop?:boolean}) {
  const store=options.store,key=options.key || runtimeKey(store);let lastUse=Date.now();
  let printPage: {token:string; document:Pick<ReturnType<ReaderStore['document']>,'id'|'title'|'markdown'|'diagrams'>} | undefined;
  const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  const server=Bun.serve({hostname:'127.0.0.1',port:options.port??18731,maxRequestBodySize:8*1024*1024,
    async fetch(req) {
      const url=new URL(req.url),host=req.headers.get('host');
      if (![ `127.0.0.1:${server.port}`, `localhost:${server.port}` ].includes(host || '')) return json({error:'不支持的主机'},403);
      if (url.pathname==='/api/reader/health') return json({service:options.desktop?'answerlens-test':'answerlens',version});
      if ((url.pathname==='/' || /^\/reader\/[\w.-]+$/.test(url.pathname)) && req.method==='GET') {
        return new Response(options.html.replaceAll('__ANSWERLENS_TOKEN__',key),{headers:{'Content-Type':'text/html; charset=utf-8',
          'Cache-Control':'no-store','Set-Cookie':`AnswerLensSession=${key}; HttpOnly; SameSite=Strict; Path=/`,
          'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"}});
      }
      if (req.method==='GET' && printPage && url.pathname==='/print/'+printPage.token) {
        const payload=JSON.stringify(printPage.document).replaceAll('<','\\u003c');
        const html=options.html.replace('<head>', () => '<head><script type="application/json" id="answerlens-print">'+payload+'</script>');
        return new Response(html,{headers:{
          'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'Set-Cookie':`AnswerLensSession=${key}; HttpOnly; SameSite=Strict; Path=/`,
          'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        }});
      }
      const origin=req.headers.get('origin');
      if (origin && origin!==url.origin) return json({error:'仅接受同源请求'},403);
      const assetRequest=/^\/api\/reader\/documents\/[^/]+\/asset$/.test(url.pathname);
      const cookie=/(?:^|;\s*)AnswerLensSession=([^;]+)/.exec(req.headers.get('cookie')||'')?.[1] || '';
      const supplied=req.headers.get('X-AnswerLens-Key') || (assetRequest ? cookie : '');
      if (!equal(supplied,key)) return json({error:'需要本机阅读会话认证'},403);
      if (assetRequest && req.headers.get('sec-fetch-site') && req.headers.get('sec-fetch-site')!=='same-origin') return json({error:'仅接受同源图片'},403);
      lastUse=Date.now();
      try {
        if (url.pathname==='/api/reader/keepalive' && req.method==='GET') return new Response(null,{status:204});
        if (url.pathname==='/api/reader/documents' && req.method==='GET') return json(store.library());
        if (url.pathname==='/api/reader/library/relationships' && req.method==='GET') return json(store.libraryRelationships());
        if (url.pathname==='/api/reader/library/folders' && req.method==='POST') return json(store.manageFolder({op:'create',...await req.json()}));
        if (url.pathname==='/api/reader/library/documents' && req.method==='POST') return json(store.manageDocuments(await req.json()));
        if (url.pathname==='/api/reader/register' && req.method==='POST') {
          const body=await req.json();
          if (!body || typeof body.input!=='string' || !['text','file'].includes(body.kind)) throw new ReaderError(400,'导入数据无效');
          return json({id:store.register(body.input,body.kind==='text', {...body, reuseOriginal: options.desktop})});
        }
        const match=/^\/api\/reader\/documents\/([^/]+)(?:\/(pdf|annotations|progress|asset|diagram|equations|graph|replies|library|opened))?$/.exec(url.pathname);
        if (match) {
          const id=decodeURIComponent(match[1]),kind=match[2];
          if (kind==='pdf' && req.method==='POST') {
            server.timeout(req,45);
            if (printPage) throw new ReaderError(409,'A PDF export is already in progress');
            const {title,markdown,diagrams}=store.document(id);
            printPage={token:randomBytes(24).toString('hex'),document:{id,title,markdown,diagrams}};
            try {
              const pdf=await exportPdf(`http://127.0.0.1:${server.port}/print/${printPage.token}`);
              return new Response(pdf,{headers:{'Content-Type':'application/pdf','Cache-Control':'no-store',
                'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(title.toWellFormed()+'.pdf')}});
            } finally { printPage=undefined; }
          }
          if(kind==='diagram' && req.method==='POST')return json(store.repairDiagram(id,await req.json()));
          if (kind==='equations' && req.method==='GET') return json(store.equationSources(id));
          if (kind==='graph' && req.method==='GET') return json(store.graph(id));
          if (!kind && req.method==='GET') return json(store.document(id));
          if (kind==='opened' && req.method==='POST') {store.recordOpen(id);return json({ok:true});}
          if (kind==='library' && req.method==='POST') return json(store.manageDocument(id,await req.json()));
          if (kind==='replies' && req.method==='POST') return json(store.saveReplies(id,await req.json()));
          if (kind==='annotations' && req.method==='POST') return json(store.saveAnnotation(id,await req.json()));
          if (kind==='annotations' && req.method==='GET') return json(store.annotations(id));
          if (kind==='progress' && req.method==='POST') return json(store.progress(id,await req.json()));
          if (kind==='asset' && req.method==='GET') return new Response(Bun.file(store.asset(id,url.searchParams.get('path')||'')),{headers:{'X-Content-Type-Options':'nosniff'}});
        }
        return json({error:'没有这个接口'},404);
      } catch(error:any) {
        if (error instanceof ReaderError) return json({error:error.message},error.status);
        if (error?.code==='ENOENT') return json({error:'文档或 OneDrive 暂时不可用'},404);
        if (error instanceof SyntaxError || error instanceof URIError) return json({error:'请求格式无效'},400);
        console.error('[AnswerLens]',error?.message || '保存失败');return json({error:'读取或保存失败，请检查 OneDrive 状态'},503);
      }
    }});
  const idle=setInterval(()=>{
    if (Date.now()-lastUse>(options.idleMs??600_000)) {server.stop();clearInterval(idle);}
  },30_000);idle.unref();
  return {server,key,stop(){clearInterval(idle);server.stop(true);}};
}

#!/usr/bin/env bun
import {version} from '../package.json';
import { readFileSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ReaderStore } from './store';
import { createReaderServer, runtimeKey } from './http';
// @ts-ignore Bun embeds the built page in the executable.
import pagePath from '../dist/index.html' with {type:'file'};

declare const ANSWERLENS_DESKTOP: boolean;
const desktop = typeof ANSWERLENS_DESKTOP !== 'undefined' && ANSWERLENS_DESKTOP;
const testRoot = join(homedir(), 'Library/Application Support/AnswerLens Test');
const store = desktop ? new ReaderStore(join(testRoot, 'Archive'), testRoot) : new ReaderStore();
const service = desktop ? 'answerlens-test' : 'answerlens';
const port = desktop ? 18732 : Number(process.env.ANSWERLENS_PORT || 18731);
const base=`http://127.0.0.1:${port}`;
const args=process.argv.slice(2),noOpen=args.includes('--no-open'),words=args.filter(a=>a!=='--no-open');
async function healthy() {
  const response=await fetch(base+'/api/reader/health',{signal:AbortSignal.timeout(1000)});
  const status = await response.json().catch(() => null);
  if (!response.ok || status?.service !== service) throw new Error(`端口 ${port} 被其他程序占用`);
}
async function ensureServer() {
  try {await healthy();return;}
  catch(error:any) {if (error.message?.includes('占用')) throw error;}
  mkdirSync(store.stateRoot,{recursive:true,mode:0o700});
  const log=openSync(join(store.stateRoot,'server.log'),'a');
  const command=Bun.main.includes('$bunfs') ? [] : [fileURLToPath(import.meta.url)];
  const child=spawn(process.execPath,[...command,'serve'],{detached:true,stdio:['ignore',log,log],env:process.env});child.unref();closeSync(log);
  for (let i=0;i<40;i++) {try {await healthy();return;} catch(error:any) {if (error.message?.includes('占用')) throw error;} await Bun.sleep(100);}
  throw new Error('AnswerLens 未能启动，请查看 '+join(store.stateRoot,'server.log'));
}

try {
  if (words[0]==='--version' || words[0]==='-v') console.log('AnswerLens '+version);
  else if (words[0]==='serve') {
    const app=createReaderServer({store,port,desktop,html:readFileSync(pagePath as unknown as string,'utf8')});
    process.on('SIGTERM',()=>{app.stop();process.exit(0);});process.on('SIGINT',()=>{app.stop();process.exit(0);});
    console.log('AnswerLens '+base);
  } else if (!words.length || words[0]==='--help' || words[0]==='-h') console.log(
    'AnswerLens — 阅读、批注和追问 AI 回答\n\nanswerlens clipboard        打开剪贴板 Markdown\nanswerlens open <file.md>   打开文档，或继续阅读已有归档\nanswerlens library         打开阅读库\n\n--no-open  只输出本地地址，不打开浏览器');
  else {
    if (!['open','clipboard','library'].includes(words[0])) throw new Error('未知命令，请运行 answerlens --help');
    if (words[0]==='open' && !words[1]) throw new Error('请提供 Markdown 文件路径');
    let input=words[1];
    if (words[0]==='open') input=resolve(input.startsWith('~/') ? join(homedir(),input.slice(2)) : input);
    if (words[0]==='clipboard') {input=execFileSync('/usr/bin/pbpaste',['-Prefer','txt'],{encoding:'utf8',env:{...process.env,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}});if(!input.trim())throw new Error('剪贴板中没有文字');}
    await ensureServer();
    let url=base;
    if (words[0]!=='library') {
      const response=await fetch(base+'/api/reader/register',{method:'POST',headers:{'Content-Type':'application/json','X-AnswerLens-Key':runtimeKey(store)},
        body:JSON.stringify({kind:words[0]==='clipboard'?'text':'file',input})});
      const body=await response.json();if(!response.ok)throw new Error(body.error);url+='/reader/'+body.id;
    }
    console.log(url);if(!noOpen) execFileSync('/usr/bin/open',[url]);
  }
} catch(error:any) {
  console.error('AnswerLens: '+error.message);
  if(!noOpen)try{execFileSync('/usr/bin/osascript',['-e','on run argv\ndisplay notification (item 1 of argv) with title "AnswerLens"\nend run',error.message]);}catch{}
  process.exitCode=1;
}

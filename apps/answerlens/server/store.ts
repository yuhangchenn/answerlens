import {extractMermaidSource} from '../shared/mermaidSource';
import {extractNotation} from './notation';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, lstatSync, writeFileSync, unlinkSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname, basename, extname, relative, sep } from 'node:path';
import { homedir } from 'node:os';
import { normalizeMarkdown } from './normalize';

export const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export class ReaderError extends Error { constructor(public status: number, message: string) { super(message); } }
export type Descriptor = { blockId: string; textHash: string; textLength: number };
export type RangeChange = Descriptor & { start: number; end: number };
type BlockProgress = { textHash: string; textLength: number; readRanges: number[][] };
export type Progress = { bodyBlockIds?:string[]; version: 2; documentHash: string; blocks: Record<string, BlockProgress>; legacyReadBlocks: string[]; updatedAt: string };
const hashPattern = /^[a-f0-9]{64}$/;
const blockPattern = /^block-\d{1,8}$/;

export function atomicJson(path: string, value: unknown) {
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new ReaderError(403, '不能写入符号链接');
  const temp = join(dirname(path), '.' + basename(path) + '-' + randomUUID() + '.tmp');
  try { writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); renameSync(temp, path); }
  finally { if (existsSync(temp)) unlinkSync(temp); }
}
export function updateRanges(existing: number[][], start: number, end: number, read: boolean): number[][] {
  if (read) {
    const merged: number[][] = [];
    for (const [left, right] of [...existing, [start, end]].sort((a,b) => a[0]-b[0])) {
      const last = merged.at(-1);
      if (last && left <= last[1]) last[1] = Math.max(last[1], right); else merged.push([left,right]);
    }
    return merged;
  }
  return existing.flatMap(([left,right]) => right <= start || left >= end ? [[left,right]] :
    [...(left < start ? [[left,start]] : []), ...(right > end ? [[end,right]] : [])]);
}
function validateDescriptor(item: any): void {
  if (!item || !blockPattern.test(item.blockId) || !hashPattern.test(item.textHash) ||
      !Number.isInteger(item.textLength) || item.textLength <= 0 || item.textLength > 10_000_000)
    throw new ReaderError(400, '文字位置数据无效');
}
export function recoverFeedback(folder: string): any[] {
  const file = join(folder, 'feedback.json');
  if (!existsSync(file)) return [];
  const feedback = JSON.parse(readFileSync(file, 'utf8')).feedback;
  if (typeof feedback !== 'string' || !feedback.trim()) return [];
  const matches = [...feedback.matchAll(/^##\s+\d+\.\s+\(line\s+\d+\)\s+Feedback on:\s+"([\s\S]*?)"\r?\n((?:>[^\n]*(?:\n|$))+)/gm)];
  const count = /have (\d+) pieces? of feedback/.exec(feedback);
  const rows = count && matches.length === Number(count[1]) ? matches.map(m => [m[1], m[2].trimEnd().split('\n').map(s => s.replace(/^> ?/, '')).join('\n')]) : [['', feedback]];
  return rows.map(([quote,text], i) => ({ id: 'recovered-' + sha(folder + i + quote + text).slice(0,24),
    blockId: 'block-0', startOffset: 0, endOffset: quote.length, type: quote ? 'COMMENT' : 'GLOBAL_COMMENT',
    originalText: quote, text, createdA: statSync(file).mtimeMs }));
}

function localArchive(home = homedir()) {
  return join(home,'Library','Application Support','AnswerLens','Archive');
}
export function defaultArchive(home = homedir()) {
  const local = localArchive(home);
  if (existsSync(local)) return local;
  const cloud = join(home,'Library','CloudStorage');
  if (!existsSync(cloud)) return local;
  const candidates = readdirSync(cloud).filter(name=>name.startsWith('OneDrive-'))
    .map(name=>join(cloud,name,'AnswerLens'))
    .filter(path=>statSync(path,{throwIfNoEntry:false})?.isDirectory());
  return candidates.length === 1 ? candidates[0] : local;
}

export class ReaderStore {
  root: string; stateRoot: string;
  constructor(root = process.env.ANSWERLENS_ARCHIVE || defaultArchive(),
              stateRoot = process.env.ANSWERLENS_STATE_DIR || join(homedir(), 'Library/Application Support/AnswerLens')) {
    this.root = resolve(root); this.stateRoot = resolve(stateRoot);
  }
  folder(id: string): string {
    if (!/^[a-zA-Z0-9_.-]{1,200}$/.test(id) || id === '.' || id === '..') throw new ReaderError(400, '文档标识无效');
    const folder = realpathSync(join(this.root, id));
    if (dirname(folder) !== realpathSync(this.root)) throw new ReaderError(403, '文档超出归档范围');
    const source = realpathSync(join(folder, 'source.md'));
    if (dirname(source) !== folder) throw new ReaderError(403, '文档超出归档范围');
    return folder;
  }
  private json(folder: string, name: string): any | null {
    const file = join(folder, name);
    if (!existsSync(file)) return null;
    if (lstatSync(file).isSymbolicLink()) throw new ReaderError(403, '归档数据不能使用符号链接');
    try { return JSON.parse(readFileSync(file, 'utf8')); }
    catch { throw new ReaderError(422, name + ' 无法读取，原文件已保留'); }
  }
  private backup(id: string, kind: string, value: unknown) {
    const folder = join(this.stateRoot, 'backups'); mkdirSync(folder, { recursive: true, mode: 0o700 });
    atomicJson(join(folder, id + '-' + kind + '-' + Date.now() + '-' + randomUUID().slice(0,8) + '.json'), value);
  }
  register(input: string, clipboard = false, options: {folderId?: unknown; title?: unknown; previousDocumentId?: unknown; reuseOriginal?: boolean} = {}): string {
    return this.withIndex(()=>this.registerIndexed(input,clipboard,options));
  }
  private registerIndexed(input: string, clipboard: boolean, options: {folderId?: unknown; title?: unknown; previousDocumentId?: unknown; reuseOriginal?: boolean}): string {
    let source = '', title = '剪贴板回答', originalPath: string | null = null;
    if (clipboard) source = input;
    else {
      let requested = resolve(input.startsWith('~/') ? join(homedir(),input.slice(2)) : input);
      const legacy = join(dirname(this.root), 'Plannotator');
      // Map old absolute paths before requiring the old file to exist.
      if (requested.startsWith(legacy + sep)) requested = join(this.root, relative(legacy, requested));
      else {
        const marker=requested.indexOf(sep+'Plannotator'+sep);
        if(marker>=0)try {
          if(realpathSync(requested.slice(0,marker))===realpathSync(dirname(this.root)))
            requested=join(this.root,requested.slice(marker+('Plannotator'.length+2)));
        }catch{}
      }
      requested = realpathSync(requested);
      if (!['.md','.markdown'].includes(extname(requested).toLowerCase())) throw new ReaderError(400, '请选择 Markdown 文件');
      if (basename(requested) === 'source.md' && existsSync(this.root) && dirname(dirname(requested)) === realpathSync(this.root)) {
        const id = basename(dirname(requested)); this.folder(id); return id;
      }
      source = readFileSync(requested, 'utf8'); title = basename(requested); originalPath = requested;
    }
    if (!source.trim()) throw new ReaderError(400, clipboard ? '剪贴板中没有文字' : '文档内容为空');
    if (this.root !== localArchive() && !existsSync(dirname(this.root))) throw new ReaderError(503, '归档文件夹不可用');
    mkdirSync(this.root, { recursive: true });
    this.recoverLibrary();
    let previousDocumentId: string | undefined;
    if (options.previousDocumentId !== undefined) {
      if (!clipboard || typeof options.previousDocumentId !== 'string')
        throw new ReaderError(400,'请选择独立文档');
      previousDocumentId = options.previousDocumentId;
      this.sequenceRoot(previousDocumentId);
      if (this.sequenceIds(previousDocumentId).nextId)
        throw new ReaderError(409,'请先解除已有的前后篇关系');
    }
    const folderId = previousDocumentId
      ? this.archiveIndex().documentsById.get(previousDocumentId)?.folderId ?? null
      : options.folderId ?? null;
    if (folderId !== null && !this.folders().some(folder=>folder.id===folderId)) throw new ReaderError(400,'文件夹不存在');
    const customTitle = options.title === undefined || options.title === '' ? undefined : this.validTitle(options.title);
    const extracted=extractNotation(normalizeMarkdown(source));
    if (options.reuseOriginal && originalPath && options.folderId === undefined && options.title === undefined) {
      for (const [id, metadata] of this.archiveIndex().documentsById) {
        if (metadata.kind === 'reply' || metadata.originalPath !== originalPath) continue;
        try {
          if (this.source(id).markdown === extracted.markdown &&
              JSON.stringify(metadata.notation ?? []) === JSON.stringify(extracted.notation ?? [])) return id;
        } catch (error) {
          if (!(error instanceof ReaderError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    }
    const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0,19) + '_' + randomUUID().slice(0,8);
    const stage = join(this.root,'.stage-'+randomUUID());
    mkdirSync(stage,{mode:0o700});
    try {
      writeFileSync(join(stage,'source.md'), extracted.markdown, {mode:0o600});
      atomicJson(join(stage,'document.json'), {
        version:1,notation:extracted.notation,title,customTitle,folderId,originalPath,previousDocumentId,createdAt:new Date().toISOString(),
      });
      renameSync(stage,join(this.root,id));
    } finally {rmSync(stage,{recursive:true,force:true});}
    return id;
  }
  private source(id: string, expected?: string) {
    const folder = this.folder(id), markdown = readFileSync(join(folder, 'source.md'), 'utf8'), documentHash = sha(markdown);
    if (expected && expected !== documentHash) throw new ReaderError(409, '正文已变化，请重新打开文档');
    return { folder, markdown, documentHash };
  }
  annotations(id: string, expected?: string) {
    const {folder,documentHash} = this.source(id, expected);
    let saved = this.json(folder, 'annotations.json');
    if (saved && (!saved.snapshot || !Array.isArray(saved.snapshot.annotations))) throw new ReaderError(422, '批注文件格式无效，原文件已保留');
    if (!saved) saved = { version: 1, documentHash, snapshot: { annotations: recoverFeedback(folder), codeAnnotations: [], globalAttachments: [] }, observedAt: 0 };
    if (saved.documentHash !== documentHash) {
      this.backup(id,'annotations-old-source',saved);
      saved = { ...saved, documentHash, snapshot: { ...saved.snapshot,
        annotations: [...saved.snapshot.annotations,...(saved.snapshot.codeAnnotations || [])].map(a => ({...a,type:'GLOBAL_COMMENT', previousQuote:a.originalText,originalText:'',blockId:'',startOffset:0,endOffset:0})),codeAnnotations:[] } };
    }
    if (!existsSync(join(folder,'annotations.json')) || saved.documentHash !== this.json(folder,'annotations.json')?.documentHash)
      atomicJson(join(folder,'annotations.json'),saved);
    return saved;
  }
  saveAnnotation(id:string,data:any) { return this.withIndex(()=>this.saveAnnotationIndexed(id,data)); }
  private saveAnnotationIndexed(id:string,data:any) {
    const {folder,documentHash} = this.source(id,data.documentHash);
    if (!hashPattern.test(data.documentHash || '')) throw new ReaderError(400,'缺少正文版本');
    const saved = this.annotations(id,documentHash);
    const snapshot = { ...saved.snapshot, annotations:[...saved.snapshot.annotations], codeAnnotations:[...(saved.snapshot.codeAnnotations || [])] };
    if (data.op === 'mark-copied') {
      if (!Array.isArray(data.ids) || !data.ids.length || data.ids.some((id: unknown) => typeof id !== 'string'))
        throw new ReaderError(400, '疑问标识无效');
      const ids = new Set(data.ids);
      const mark = (note: any) => ids.has(note.id) ? {...note, copiedToChatGPT: true} : note;
      snapshot.annotations = snapshot.annotations.map(mark);
      snapshot.codeAnnotations = snapshot.codeAnnotations.map(mark);
    } else if (data.op === 'delete') {
      if (typeof data.id !== 'string') throw new ReaderError(400,'批注标识无效');
      const replies = this.readReplies(id);
      const targets = replies.filter(r=>r.questionId===data.id);
      const children = targets.flatMap(r=>[...this.descendants(r.childDocumentId),r.childDocumentId]);
      if (children.length && data.deleteReplyCount !== children.length) throw new ReaderError(409,'请确认关联回复数量');
      for (const child of children) this.removeIndexedDocument(child);
      atomicJson(join(folder,'question-replies.json'),replies.filter(r=>r.questionId!==data.id).map(({body,descendantCount,...ref})=>ref));
      snapshot.annotations = snapshot.annotations.filter(a => a.id !== data.id);
      snapshot.codeAnnotations = snapshot.codeAnnotations.filter(a => a.id !== data.id);
    } else if (data.op === 'upsert') {
      const a = data.annotation;
      if (!a || typeof a.id !== 'string' || a.id.length > 200 || !['COMMENT','GLOBAL_COMMENT'].includes(a.type) ||
          typeof a.text !== 'string' || !a.text.trim() || typeof a.originalText !== 'string') throw new ReaderError(400,'批注内容无效');
      const codeIndex = snapshot.codeAnnotations.findIndex(old => old.id === a.id);
      const index = snapshot.annotations.findIndex(old => old.id === a.id);
      if (codeIndex >= 0) snapshot.codeAnnotations[codeIndex] = a;
      else if (index >= 0) snapshot.annotations[index] = a;
      else snapshot.annotations.push(a);
    } else throw new ReaderError(400,'批注操作无效');
    const result = { version:1,documentHash,snapshot,observedAt:Date.now(),updatedAt:new Date().toISOString() };
    atomicJson(join(folder,'annotations.json'),result); return result;
  }
  progress(id: string, data: any = {}) {
    const {folder,documentHash} = this.source(id,data.documentHash);
    let saved = this.json(folder,'reading-progress.json'), changed = false;
    if (saved && ![1,2].includes(saved.version)) throw new ReaderError(422,'进度文件格式无效，原文件已保留');
    if (saved && (saved.version === 1 || saved.documentHash !== documentHash)) {
      this.backup(id,'progress',saved);
      saved = saved.documentHash === documentHash ? { version:2,documentHash,blocks:{},legacyReadBlocks:saved.readBlocks || [] } : null;
      changed = true;
    }
    if (!saved) { saved = { version:2,documentHash,blocks:{},legacyReadBlocks:[] }; changed = true; }
    if (!saved.blocks || !Array.isArray(saved.legacyReadBlocks)) throw new ReaderError(422,'进度文件格式无效，原文件已保留');
    for(const [blockId,block] of Object.entries(saved.blocks) as Array<[string,any]>) {
      try{validateDescriptor({blockId,...block});}catch{throw new ReaderError(422,'进度文件格式无效，原文件已保留');}
      if(!Array.isArray(block.readRanges))throw new ReaderError(422,'进度文件格式无效，原文件已保留');
      let prior=-1;
      for(const pair of block.readRanges) {
        if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isInteger)||pair[0]<0||pair[0]>=pair[1]||pair[1]>block.textLength||pair[0]<=prior)
          throw new ReaderError(422,'进度文件格式无效，原文件已保留');
        prior=pair[1];
      }
    }
    const descriptions = data.descriptors || [];
    if (!Array.isArray(descriptions) || descriptions.length > 5000) throw new ReaderError(400,'文字数据过多');
    for (const item of descriptions) validateDescriptor(item);
    if (data.op === 'mark') {
      if(!hashPattern.test(data.documentHash || ''))throw new ReaderError(400,'缺少正文版本');
      if (typeof data.isRead !== 'boolean' || !Array.isArray(data.changes) || !data.changes.length || data.changes.length > 5000)
        throw new ReaderError(400,'选区无效');
      for (const item of data.changes) {
        validateDescriptor(item);
        if (!Number.isInteger(item.start) || !Number.isInteger(item.end) || item.start < 0 || item.end <= item.start || item.end > item.textLength)
          throw new ReaderError(400,'选区位置无效');
        const prior = saved.blocks[item.blockId];
        if (prior && (prior.textHash !== item.textHash || prior.textLength !== item.textLength)) throw new ReaderError(409,'渲染内容已变化，请重新打开文档');
      }
    }
    if (data.op === 'load' && data.documentHash === documentHash && Array.isArray(data.descriptors)) {
      const bodyBlockIds=descriptions.map((item:Descriptor)=>item.blockId);
      if(JSON.stringify(bodyBlockIds)!==JSON.stringify(saved.bodyBlockIds)){
        saved.bodyBlockIds=bodyBlockIds;
        changed=true;
      }
    }
    const legacy = new Set<string>(saved.legacyReadBlocks);
    for (const item of descriptions) {
      const prior = saved.blocks[item.blockId];
      if (!prior || prior.textHash !== item.textHash || prior.textLength !== item.textLength) {
        if (prior) this.backup(id,'render-progress',saved);
        saved.blocks[item.blockId] = { textHash:item.textHash,textLength:item.textLength,readRanges:legacy.has(item.blockId) ? [[0,item.textLength]] : [] };
        legacy.delete(item.blockId); changed = true;
      }
    }
    if (data.op === 'mark') for (const item of data.changes) {
      const block = saved.blocks[item.blockId] ||= { textHash:item.textHash,textLength:item.textLength,readRanges:legacy.has(item.blockId) ? [[0,item.textLength]] : [] };
      legacy.delete(item.blockId); block.readRanges = updateRanges(block.readRanges,item.start,item.end,data.isRead); changed = true;
    }
    saved.legacyReadBlocks = [...legacy].sort();
    if (changed) { saved.updatedAt = new Date().toISOString(); atomicJson(join(folder,'reading-progress.json'),saved); }
    return saved as Progress;
  }
  private index?: {
    documentsById: Map<string,any>;
    childrenById: Map<string,Set<string>>;
    documentsByFolder: Map<string|null,Set<string>>;
  };
  private sequenceNext?: Map<string,string>;
  private indexing=false;
  private withIndex<T>(operation:()=>T):T {
    if (this.indexing) return operation();
    this.indexing=true;
    try { return operation(); }
    finally { this.index=undefined; this.sequenceNext=undefined; this.indexing=false; }
  }
  protected scanArchive() {
    return readdirSync(this.root,{withFileTypes:true});
  }
  private archiveIndex() {
    if (!this.index) {
      this.index={documentsById:new Map(),childrenById:new Map(),documentsByFolder:new Map()};
      if (existsSync(this.root)) for (const entry of this.scanArchive()) {
        if (!entry.isDirectory() || entry.name.startsWith('.stage-') || !/^[a-zA-Z0-9_.-]+$/.test(entry.name)) continue;
        if (!existsSync(join(this.root,entry.name,'source.md'))) continue;
        try { this.updateIndex(entry.name,this.json(join(this.root,entry.name),'document.json') ?? {}); }
        catch(error) {
          // An unreadable reply can conceal a subtree. Preserve the existing failure behavior.
          if (entry.name.startsWith('reply-')) throw error;
        }
      }
    }
    return this.index;
  }
  private updateIndex(id:string,meta?:any) {
    const index=this.index;
    if (!index) return;
    this.sequenceNext=undefined;
    const group = (value:any,create:boolean) => {
      const map:Map<string|null,Set<string>> = value.kind==='reply' ? index.childrenById : index.documentsByFolder;
      const key = value.kind==='reply' ? value.parentDocumentId : value.folderId ?? null;
      if (create && !map.has(key)) map.set(key,new Set());
      return map.get(key);
    };
    const previous=index.documentsById.get(id);
    if(previous) group(previous,false)?.delete(id);
    if(meta) {
      index.documentsById.set(id,meta);
      group(meta,true)?.add(id);
    } else index.documentsById.delete(id);
  }
  private removeIndexedDocument(id:string) {
    rmSync(this.managedFolder(id),{recursive:true});
    this.updateIndex(id);
  }
  private children(id:string) {
    const index=this.archiveIndex();
    return [...(index.childrenById.get(id) ?? [])].map(childDocumentId=>({
      ...index.documentsById.get(childDocumentId),childDocumentId,
    }));
  }
  private readReplies(id: string) {
    const folder = this.folder(id);
    const stored = this.json(folder,'question-replies.json') ?? [];
    if (!Array.isArray(stored)) throw new ReaderError(422,'回复文件格式无效');
    for (const reply of stored) {
      if (typeof reply.body !== 'string') continue;
      const child = 'reply-' + sha(JSON.stringify([id,reply.id]));
      const extracted=extractNotation(reply.body);
      const target = join(this.root,child);
      if (!existsSync(target)) {
        const stage = join(this.root,'.stage-'+randomUUID());
        mkdirSync(stage,{mode:0o700});
        writeFileSync(join(stage,'source.md'),extracted.markdown,{mode:0o600});
        atomicJson(join(stage,'document.json'),{version:1,kind:'reply',notation:extracted.notation,title:reply.title,
          rootId:this.json(folder,'document.json')?.rootId ?? id,parentDocumentId:id,
          parentQuestionId:reply.questionId,replyId:reply.id,sourceId:reply.sourceId});
        renameSync(stage,target);
        if (this.index) this.updateIndex(child,this.json(target,'document.json'));
      }
      if (extractNotation(this.source(child).markdown).markdown !== extracted.markdown) throw new ReaderError(409,'回复正文不一致');
    }
    const refs = this.children(id).map(child => ({id:child.replyId,questionId:child.parentQuestionId,
      title:child.title,childDocumentId:child.childDocumentId,sourceId:child.sourceId}));
    const byId=new Map(refs.map(ref=>[ref.id,ref]));
    const storedIds=new Set(stored.map(reply=>reply.id));
    if (stored.some(reply=>!byId.has(reply.id))) throw new ReaderError(409,'关联回复尚未同步');
    const ordered=[...refs.filter(ref=>!storedIds.has(ref.id)),...stored.map(reply=>byId.get(reply.id)!)];
    if (JSON.stringify(stored)!==JSON.stringify(ordered)) atomicJson(join(folder,'question-replies.json'),ordered);
    return ordered.map(ref=>{
      const {folder,markdown,documentHash}=this.source(ref.childDocumentId);
      const body=extractNotation(extractMermaidSource(markdown)).markdown;
      return {...ref,title:this.documentTitle({kind:'reply',title:ref.title},body),descendantCount:this.descendants(ref.childDocumentId).length,body,documentHash,diagrams:this.previewDiagrams(folder,body)};
    });
  }
  private descendants(id:string):string[] {
    const {childrenById}=this.archiveIndex();
    const seen=new Set([id]);
    const stack=[...(childrenById.get(id) ?? [])];
    const result:string[]=[];
    while(stack.length) {
      const child=stack.pop()!;
      if(seen.has(child)) continue;
      seen.add(child);
      result.push(child);
      for(const next of childrenById.get(child) ?? []) stack.push(next);
    }
    return result.reverse();
  }
  saveReplies(id:string,data:any) { return this.withIndex(()=>this.saveRepliesIndexed(id,data)); }
  private saveRepliesIndexed(id:string,data:any) {
    const {folder, documentHash} = this.source(id, data.documentHash);
    if (data.documentHash !== documentHash || !Array.isArray(data.replies) || !data.replies.length)
      throw new ReaderError(400, '缺少正文版本或待关联的回复');
    const snapshot = this.annotations(id, documentHash).snapshot;
    const questions = new Set([...snapshot.annotations, ...(snapshot.codeAnnotations || [])]
      .filter(note => note.type !== 'DELETION' && (note.text || note.comment)?.trim()).map(note => note.id));
    const stored = this.json(folder, 'question-replies.json') ?? [];
    if (!Array.isArray(stored)) throw new ReaderError(422, '回复文件格式无效');
    if (data.sourceId !== undefined && (typeof data.sourceId !== 'string' || data.sourceId === id))
      throw new ReaderError(400, '回复来源无效');
    if (data.sourceId) this.folder(data.sourceId);
    for (const item of data.replies) {
      if (!item || !questions.has(item.questionId) || typeof item.body !== 'string' || !item.body.trim() || typeof item.title !== 'string')
        throw new ReaderError(400, '请关联到仍存在的疑问并提供回复正文');
    }
    const byId=new Map(stored.map(reply=>[reply.id,reply]));
    for (const item of data.replies) {
      const body = normalizeMarkdown(item.body).trim();
      const key = sha(JSON.stringify([item.questionId, body]));
      const existing = byId.get(key);
      if (existing) {
        if (data.sourceId && !existing.sourceId) existing.sourceId = data.sourceId;
        continue;
      }
      const reply={id:key,questionId:item.questionId,title:this.documentTitle({kind:'reply',title:item.title.trim()},body),body,sourceId:data.sourceId};
      stored.push(reply);
      byId.set(key,reply);
    }
    atomicJson(join(folder, 'question-replies.json'), stored);
    return {replies: this.readReplies(id)};
  }

  equationSources(id:string) {
    return this.withIndex(()=>{
      const {documentsById}=this.archiveIndex();
      if(!documentsById.has(id))throw new ReaderError(404,'文档不存在');
      const eligible=new Set<string>(), path=new Set([id]);
      let chapter=id;
      while(true){
        const parent=documentsById.get(chapter)?.parentDocumentId;
        if(!parent || !documentsById.has(parent) || path.has(parent))break;
        path.add(parent);eligible.add(parent);chapter=parent;
      }
      while(true){
        const previous=this.sequenceIds(chapter).previousId;
        if(!previous || path.has(previous))break;
        path.add(previous);eligible.add(previous);
        for(const child of this.descendants(previous))eligible.add(child);
        chapter=previous;
      }
      eligible.delete(id);
      const matches:{id:string;title:string;number:string;index:number;preview:string}[]=[];
      for(const candidate of eligible){
        const markdown=this.source(candidate).markdown;
        let fence='';
        const prose=markdown.split('\n').map(line=>{
          const m=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
          if(m && !fence){fence=m[1];return '';}
          if(fence){if(m && m[1][0]===fence[0] && m[1].length>=fence.length && !m[2].trim())fence='';return '';}
          return line;
        }).join('\n').replace(/(`+)[\s\S]*?\1/g,'');
        const title=this.documentTitle(documentsById.get(candidate),markdown);
        const root=documentsById.get(candidate)?.rootId;
        const label=root && root!==candidate && documentsById.has(root)
          ? this.documentTitle(documentsById.get(root),this.source(root).markdown)+' › '+title : title;
        const counts=new Map<string,number>();
        for(const formula of prose.matchAll(/\$\$([\s\S]*?)\$\$/g)){
          const number=/\\tag\{((?:[a-z]{1,2}\.)?\d+(?:\.\d+)*[a-z]?)\}/i.exec(formula[1])?.[1];
          if(!number)continue;
          const index=counts.get(number)??0;
          counts.set(number,index+1);
          matches.push({id:candidate,title:label,number,index,preview:formula[1].trim().slice(0,100)});
        }
      }
      return matches;
    });
  }
  private diagramLines(markdown:string) {
    const found:{line:number;fingerprint:string}[]=[];
    let fence='';
    markdown.split(/\r?\n/).forEach((text,index)=>{
      const mark=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
      if(mark){
        if(!fence)fence=mark[1];
        else if(mark[1][0]===fence[0] && mark[1].length>=fence.length && !mark[2].trim())fence='';
      }else if(!fence && /^\s*\\?#chatgpt-mermaid-/i.test(text) && text.includes('font-family:') && text.includes('@keyframes')){
        found.push({line:index+1,fingerprint:sha(text)});
      }
    });
    return found;
  }
  private previewDiagrams(folder:string,markdown:string) {
    const diagrams=this.diagramLines(markdown);
    if (!diagrams.length) return [];
    const repairs=this.json(folder,'diagram-repairs.json') ?? {};
    return diagrams.map(diagram=>({...diagram,code:repairs[diagram.line+'-'+diagram.fingerprint] ?? null}));
  }
  repairDiagram(id:string,data:any){
    const {folder,markdown,documentHash}=this.source(id,data.documentHash);
    if(data.documentHash!==documentHash || !this.diagramLines(markdown).some(d=>d.line===data.line && d.fingerprint===data.fingerprint))
      throw new ReaderError(409,'图表原文已改变');
    if(data.code!==null && (typeof data.code!=='string' || !data.code.trim() || data.code.length>100000))
      throw new ReaderError(400,'图表源码无效');
    const path=join(folder,'diagram-repairs.json'), repairs=this.json(folder,'diagram-repairs.json') ?? {};
    const key=data.line+'-'+data.fingerprint;
    if(data.code===null)delete repairs[key];else repairs[key]=data.code;
    atomicJson(path,repairs);
    return {ok:true};
  }
  graph(id:string) {
    return this.withIndex(()=>{
      const index=this.archiveIndex();
      if (!index.documentsById.has(id)) throw new ReaderError(404,'文档不存在');
      const nodes:{id:string;title:string}[]=[];
      const edges:{from:string;to:string;kind:'sequence'|'reply'}[]=[];
      const seen=new Set([id]);
      for (const current of seen) {
        const meta=index.documentsById.get(current);
        nodes.push({id:current,title:this.documentTitle(meta,this.source(current).markdown)});
        const {previousId,nextId}=this.sequenceIds(current);
        if (previousId) {
          edges.push({from:previousId,to:current,kind:'sequence'});
          seen.add(previousId);
        }
        if (nextId) seen.add(nextId);
        if (meta.kind==='reply' && index.documentsById.has(meta.parentDocumentId)) {
          edges.push({from:meta.parentDocumentId,to:current,kind:'reply'});
          seen.add(meta.parentDocumentId);
        }
        for (const child of index.childrenById.get(current) ?? []) seen.add(child);
      }
      return {nodes,edges};
    });
  }
  document(id:string) { return this.withIndex(()=>this.documentIndexed(id)); }
  private documentIndexed(id:string) {
    const {folder,markdown,documentHash} = this.source(id);
    const metadata = this.json(folder,'document.json');
    const extracted=extractNotation(extractMermaidSource(markdown));
    const diagrams=this.previewDiagrams(folder,extracted.markdown);
    return { id,diagrams,markdown:extracted.markdown,notation:metadata?.notation ?? extracted.notation,documentHash,title:this.documentTitle(metadata,markdown),
      ancestors:this.ancestors(id),sequence:this.sequence(id),annotations:this.annotations(id).snapshot,progress:this.progress(id),replies:this.readReplies(id) };
  }
  private documentTitle(metadata: {title?: string; customTitle?: string; kind?: string} | null, markdown: string) {
    if (metadata?.customTitle) return metadata.customTitle;
    const title = metadata?.title;
    if (title && title !== 'source.md' && title !== '剪贴板回答') return title;
    const heading = /^#{1,6}\s+(.+)$/m.exec(markdown)?.[1]?.replace(/^\*\*|\*\*$/g,'');
    if (metadata?.kind !== 'reply') return heading || '阅读回答';
    const firstLine = markdown.trimStart().split(/\r?\n/,1)[0];
    const excerpt = /^(?:```|~~~|\$\$)/.test(firstLine) ? '' : firstLine.replace(/[*_`]/g,'').trim();
    const label = heading || excerpt;
    const characters = Array.from(label);
    return characters.length > 80 ? characters.slice(0,80).join('') + '…' : label || '阅读回答';
  }
  private sequenceRoot(id:string) {
    this.managedFolder(id);
    const index = this.archiveIndex().documentsById;
    if (!index.has(id) || index.get(id)?.kind === 'reply') throw new ReaderError(400,'请选择独立文档');
  }
  private sequenceIds(id:string) {
    const index = this.archiveIndex().documentsById;
    const meta = index.get(id);
    if (!meta || meta.kind === 'reply') return {};
    const previous = meta.previousDocumentId;
    const previousId = typeof previous === 'string' && previous !== id &&
      index.has(previous) && index.get(previous)?.kind !== 'reply' ? previous : undefined;
    if (!this.sequenceNext) {
      this.sequenceNext = new Map();
      for (const [other,candidate] of index) {
        const prior = candidate.previousDocumentId;
        if (typeof prior !== 'string' || prior === other || candidate.kind === 'reply') continue;
        const already = this.sequenceNext.get(prior);
        if (!already || other < already) this.sequenceNext.set(prior,other);
      }
    }
    return {previousId,nextId:this.sequenceNext.get(id)};
  }
  private sequence(id:string) {
    const {previousId,nextId} = this.sequenceIds(id);
    const entry = (neighbor?:string) => {
      if (!neighbor) return undefined;
      try {
        const {markdown} = this.source(neighbor);
        return {id:neighbor,title:this.documentTitle(this.archiveIndex().documentsById.get(neighbor),markdown)};
      } catch {return undefined;}
    };
    return {previous:entry(previousId),next:entry(nextId)};
  }
  private updateSequence(id:string, action:{direction:unknown; targetId:unknown}) {
    this.sequenceRoot(id);
    const {direction,targetId} = action;
    if ((direction !== 'previous' && direction !== 'next') ||
        (targetId !== null && typeof targetId !== 'string')) throw new ReaderError(400,'阅读库操作无效');
    const current = this.sequenceIds(id);
    let successor = id;
    let predecessor: string | undefined;
    if (typeof targetId !== 'string') {
      if (direction === 'next') {
        if (!current.nextId) return;
        successor = current.nextId;
      }
    } else {
      this.sequenceRoot(targetId);
      successor = direction === 'next' ? targetId : id;
      predecessor = direction === 'next' ? id : targetId;
      const currentPrevious = this.sequenceIds(successor).previousId;
      if (currentPrevious === predecessor && this.sequenceIds(predecessor).nextId === successor) return;
      if (currentPrevious || this.sequenceIds(predecessor).nextId)
        throw new ReaderError(409,'请先解除已有的前后篇关系');
      const seen = new Set([successor]);
      for (let cursor:string | undefined = predecessor; cursor; cursor = this.sequenceIds(cursor).previousId) {
        if (seen.has(cursor)) throw new ReaderError(400,'前后篇关系不能形成循环');
        seen.add(cursor);
      }
    }
    const folder = this.managedFolder(successor);
    const meta = {...this.json(folder,'document.json'),previousDocumentId:predecessor};
    atomicJson(join(folder,'document.json'),meta);
    this.updateIndex(successor,meta);
  }
  private ancestors(id:string) {
    const path = [], seen = new Set([id]);
    let meta = this.json(this.folder(id),'document.json');
    while (meta?.parentDocumentId && !seen.has(meta.parentDocumentId)) {
      const parent = meta.parentDocumentId;
      seen.add(parent);
      const question = this.annotations(parent).snapshot.annotations.find(a=>a.id===meta.parentQuestionId)?.text;
      const {folder, markdown} = this.source(parent);
      meta = this.json(folder,'document.json');
      path.unshift({id:parent,title:this.documentTitle(meta,markdown),question});
    }
    return path;
  }
  private folders() {
    return (this.json(this.root,'.library-folders.json') ?? []).map((folder,index)=>({
      parentId:null,order:index,createdAt:null,...folder,
    })) as Array<{id:string;name:string;parentId:string|null;order:number;createdAt:string|null}>;
  }
  private recoverLibrary() {
    const journal = this.json(this.root,'.library-operation.json');
    if (!journal) return;
    for (const [id, patch] of journal.documents) {
      const folder = this.managedFolder(id);
      const meta={...this.json(folder,'document.json'),...patch};
      atomicJson(join(folder,'document.json'),meta);
      this.updateIndex(id,meta);
    }
    if (journal.folders) atomicJson(join(this.root,'.library-folders.json'),journal.folders);
    unlinkSync(join(this.root,'.library-operation.json'));
  }
  private commitLibrary(documents:Array<[string,object]>, folders?:ReturnType<ReaderStore['folders']>) {
    atomicJson(join(this.root,'.library-operation.json'),{documents,folders});
    this.recoverLibrary();
    return this.library();
  }
  library() {
    this.recoverLibrary();
    return {documents:this.list(),folders:this.folders()};
  }
  libraryRelationships() {
    return this.withIndex(()=>{
      const {documentsById,childrenById}=this.archiveIndex();
      const chapters=[...documentsById.keys()].filter(id=>documentsById.get(id)?.kind!=='reply').sort();
      const successors=new Map<string,string[]>();
      const previous=new Map<string,string>();
      for (const id of chapters) {
        const predecessor=this.sequenceIds(id).previousId;
        if (!predecessor) continue;
        previous.set(id,predecessor);
        const siblings=successors.get(predecessor) ?? [];
        siblings.push(id);
        successors.set(predecessor,siblings);
      }
      const groups:{rows:{id:string;title:string;depth:number}[];related:boolean}[]=[];
      const seen=new Set<string>();
      for (const start of [...chapters.filter(id=>!previous.has(id)),...chapters]) {
        if (seen.has(start)) continue;
        const rows:typeof groups[number]['rows']=[];
        let chapterCount=0;
        const queue=[{id:start,depth:0}];
        while (queue.length) {
          const {id,depth}=queue.pop()!;
          if (seen.has(id)) continue;
          seen.add(id);
          const meta=documentsById.get(id);
          const omitted=meta?.archived===true;
          if (depth===0) {
            chapterCount++;
            for (const next of [...(successors.get(id) ?? [])].reverse()) queue.push({id:next,depth:0});
          }
          if (omitted) continue;
          let title:string;
          try { title=this.documentTitle(meta,this.source(id).markdown); }
          catch { continue; }
          rows.push({id,title,depth});
          for (const child of [...(childrenById.get(id) ?? [])].sort().reverse()) queue.push({id:child,depth:depth+1});
        }
        if (rows.length) groups.push({rows,related:chapterCount>1 || rows.length>1});
      }
      return {groups};
    });
  }
  createFolder(name: unknown) {
    return this.manageFolder({op:'create',name});
  }
  manageFolder(action:any) { return this.withIndex(()=>this.manageFolderIndexed(action)); }
  private manageFolderIndexed(action:any) {
    this.recoverLibrary();
    if (this.root !== localArchive() && !existsSync(dirname(this.root))) throw new ReaderError(503,'归档文件夹不可用');
    mkdirSync(this.root,{recursive:true});
    const folders = this.folders();
    const foldersById=new Map(folders.map(folder=>[folder.id,folder]));
    const foldersByParent=new Map<string|null,typeof folders>();
    for(const folder of folders) {
      const siblings=foldersByParent.get(folder.parentId) ?? [];
      if(!foldersByParent.has(folder.parentId)) foldersByParent.set(folder.parentId,siblings);
      siblings.push(folder);
    }
    const current = foldersById.get(action.id);
    if (action.op!=='create' && !current) throw new ReaderError(404,'文件夹不存在');
    if (action.op==='delete' && current) {
      const remaining = folders.filter(folder=>folder!==current);
      let order = Math.max(-1,...remaining.filter(folder=>folder.parentId===current.parentId).map(folder=>folder.order))+1;
      for (const child of (foldersByParent.get(current.id) ?? []).sort((a,b)=>a.order-b.order)) {
        if (remaining.some(folder=>folder!==child && folder.parentId===current.parentId && folder.name.toLowerCase()===child.name.toLowerCase()))
          throw new ReaderError(409,'上级已有同名文件夹');
        child.parentId=current.parentId;
        child.order=order++;
      }
      const documents = [...(this.archiveIndex().documentsByFolder.get(current.id) ?? [])].map(id=>{
        this.managedFolder(id);
        return [id,{folderId:current.parentId}] as [string,object];
      });
      return this.commitLibrary(documents,remaining);
    }
    if (!['create','move','rename'].includes(action.op)) throw new ReaderError(400,'阅读库操作无效');
    const parentId = action.op==='rename' ? current!.parentId : action.parentId ?? null;
    const visited = new Set([current?.id]);
    for (let next=parentId;next!==null;) {
      if (visited.has(next)) throw new ReaderError(400,'不能移动到自身或子文件夹');
      visited.add(next);
      const parent = foldersById.get(next);
      if (!parent) throw new ReaderError(400,'文件夹不存在');
      next=parent.parentId;
    }
    const name = action.op==='move' ? current!.name : typeof action.name==='string' ? action.name.trim() : '';
    if (!name || name.length>80 || /[\r\n]/.test(name)) throw new ReaderError(400,'文件夹名称须为 1 至 80 个字符');
    if (folders.some(folder=>folder!==current && folder.parentId===parentId && folder.name.toLowerCase()===name.toLowerCase()))
      throw new ReaderError(409,'文件夹已存在');
    const order = Math.max(-1,...(foldersByParent.get(parentId) ?? []).map(folder=>folder.order))+1;
    if (current) Object.assign(current,{name,parentId,order:current.parentId===parentId ? current.order : order});
    else folders.push({id:randomUUID(),name,parentId,order,createdAt:new Date().toISOString()});
    atomicJson(join(this.root,'.library-folders.json'),folders);
    return this.library();
  }
  private validTitle(value:unknown) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length>200 || /[\r\n]/.test(value))
      throw new ReaderError(400,'文档标题须为 1 至 200 个字符且为单行');
    return value.trim();
  }
  manageDocuments(action:any) { return this.withIndex(()=>this.manageDocumentsIndexed(action)); }
  private manageDocumentsIndexed(action:any) {
    this.recoverLibrary();
    if (!Array.isArray(action.ids) || !action.ids.length) throw new ReaderError(400,'阅读库操作无效');
    let patch:object;
    if (action.op==='archive' && typeof action.archived==='boolean') patch={archived:action.archived};
    else if (action.op==='move' && (action.folderId===null || this.folders().some(folder=>folder.id===action.folderId))) patch={folderId:action.folderId};
    else throw new ReaderError(400,'阅读库操作无效');
    const documents = [...new Set<string>(action.ids)].map(id=>{
      if (typeof id!=='string' || this.json(this.managedFolder(id),'document.json')?.kind==='reply')
        throw new ReaderError(400,'请选择根文档');
      return [id,patch] as [string,object];
    });
    return this.commitLibrary(documents);
  }
  recordOpen(id:string) {
    this.recoverLibrary();
    const meta = this.json(this.folder(id),'document.json') ?? {};
    const folder = this.managedFolder(meta.rootId ?? id);
    atomicJson(join(folder,'document.json'),{...this.json(folder,'document.json'),lastOpenedAt:new Date().toISOString()});
  }
  private managedFolder(id:string) {
    const root = realpathSync(this.root);
    const folder = this.folder(id);
    if (folder !== join(root,id) || lstatSync(join(root,id)).isSymbolicLink() ||
        lstatSync(join(folder,'source.md')).isSymbolicLink())
      throw new ReaderError(403, '无法管理符号链接文档');
    return folder;
  }
  manageDocument(id:string,action:any) { return this.withIndex(()=>this.manageDocumentIndexed(id,action)); }
  private manageDocumentIndexed(id:string,action:any) {
    this.recoverLibrary();
    const folder = this.managedFolder(id);
    if (action?.op === 'sequence') {
      this.updateSequence(id,action);
    } else if (action?.op === 'delete') {
      for (const child of this.descendants(id)) this.removeIndexedDocument(child);
      this.removeIndexedDocument(id);
    } else {
      const meta = this.json(folder, 'document.json') ?? {};
      if (action?.op === 'rename') {
        if (typeof action.title !== 'string' || !action.title.trim() || action.title.trim().length > 200 || /[\r\n]/.test(action.title))
          throw new ReaderError(400, '文档标题须为 1 至 200 个字符且为单行');
        meta.customTitle = action.title.trim();
      } else if (action?.op === 'archive' && typeof action.archived === 'boolean') {
        meta.archived = action.archived;
      } else if (action?.op === 'move' && (action.folderId === null ||
          (this.json(this.root,'.library-folders.json') ?? []).some(folder => folder.id === action.folderId))) {
        meta.folderId = action.folderId;
      } else throw new ReaderError(400, '阅读库操作无效');
      atomicJson(join(folder,'document.json'), meta);
      this.updateIndex(id,meta);
    }
    return this.library();
  }
  private libraryReadPercent(folder: string, documentHash: string) {
    try {
      const progress: Progress | null = this.json(folder,'reading-progress.json');
      if (progress?.version !== 2 || progress.documentHash !== documentHash || !progress.blocks) return 0;
      let read = 0;
      let total = 0;
      for (const id of progress.bodyBlockIds ?? Object.keys(progress.blocks)) {
        const block=progress.blocks[id];
        if (!Number.isInteger(block.textLength) || block.textLength <= 0 || !Array.isArray(block.readRanges)) return 0;
        total += block.textLength;
        let previousEnd = 0;
        for (const range of block.readRanges) {
          if (!Array.isArray(range) || range.length !== 2) return 0;
          const [start,end] = range;
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd || end <= start || end > block.textLength) return 0;
          read += end - start;
          previousEnd = end;
        }
      }
      return total ? read / total * 100 : 0;
    } catch {
      return 0;
    }
  }
  list() { return this.withIndex(()=>this.listIndexed()); }
  private listIndexed() {
    const index=this.archiveIndex();
    return [...index.documentsByFolder.values()].flatMap(ids=>[...ids]).sort().reverse().map(id=>{
      try {
        const {folder,markdown,documentHash}=this.source(id);
        const meta=index.documentsById.get(id);
        const descendants = this.descendants(id);
        const questionCount = [id,...descendants].reduce((count,key)=>{
          const snapshot=this.json(this.folder(key),'annotations.json')?.snapshot;
          return count+[...(snapshot?.annotations ?? []),...(snapshot?.codeAnnotations ?? [])].filter(a=>a.text || a.comment).length;
        },0);
        return {id,...this.sequenceIds(id),createdAt:meta?.createdAt,lastOpenedAt:meta?.lastOpenedAt,questionCount,replyCount:descendants.length,readPercent:this.libraryReadPercent(folder,documentHash),archived:meta?.archived === true,folderId:meta?.folderId ?? null,title:this.documentTitle(meta,markdown)}; } catch {return null;} }).filter(Boolean);
  }
  asset(id: string, requested: string) {
    const folder = this.folder(id), metadata = this.json(folder,'document.json');
    const roots = [folder,...(metadata?.originalPath ? [dirname(metadata.originalPath)] : [])];
    for (const root of roots) {
      try {
        const candidate = realpathSync(resolve(root,requested)), actualRoot = realpathSync(root);
        if (!candidate.startsWith(actualRoot + sep) || !/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(candidate) || statSync(candidate).size > 20_000_000) continue;
        return candidate;
      } catch {}
    }
    throw new ReaderError(404,'图片不存在');
  }
}

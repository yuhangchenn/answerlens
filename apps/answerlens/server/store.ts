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
export type Progress = { version: 2; documentHash: string; blocks: Record<string, BlockProgress>; legacyReadBlocks: string[]; updatedAt: string };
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
  register(input: string, clipboard = false): string {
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
    const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0,19) + '_' + randomUUID().slice(0,8);
    const folder = join(this.root, id); mkdirSync(folder, { mode: 0o700 });
    writeFileSync(join(folder, 'source.md'), normalizeMarkdown(source), { mode: 0o600 });
    atomicJson(join(folder, 'document.json'), { version: 1, title, originalPath, createdAt: new Date().toISOString() });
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
  saveAnnotation(id: string, data: any) {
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
      for (const child of children) rmSync(this.folder(child),{recursive:true});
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
  private children(id: string) {
    return readdirSync(this.root, {withFileTypes:true}).flatMap(entry => {
      if (!entry.isDirectory() || !entry.name.startsWith('reply-')) return [];
      const meta = this.json(join(this.root,entry.name),'document.json');
      return meta?.parentDocumentId === id ? [{...meta,childDocumentId:entry.name}] : [];
    });
  }
  private readReplies(id: string) {
    const folder = this.folder(id);
    const stored = this.json(folder,'question-replies.json') ?? [];
    if (!Array.isArray(stored)) throw new ReaderError(422,'回复文件格式无效');
    for (const reply of stored) {
      if (typeof reply.body !== 'string') continue;
      const child = 'reply-' + sha(JSON.stringify([id,reply.id]));
      const target = join(this.root,child);
      if (!existsSync(target)) {
        const stage = join(this.root,'.stage-'+randomUUID());
        mkdirSync(stage,{mode:0o700});
        writeFileSync(join(stage,'source.md'),reply.body,{mode:0o600});
        atomicJson(join(stage,'document.json'),{version:1,kind:'reply',title:reply.title,
          rootId:this.json(folder,'document.json')?.rootId ?? id,parentDocumentId:id,
          parentQuestionId:reply.questionId,replyId:reply.id,sourceId:reply.sourceId});
        renameSync(stage,target);
      }
      if (this.source(child).markdown !== reply.body) throw new ReaderError(409,'回复正文不一致');
    }
    const refs = this.children(id).map(child => ({id:child.replyId,questionId:child.parentQuestionId,
      title:child.title,childDocumentId:child.childDocumentId,sourceId:child.sourceId}));
    refs.sort((a,b)=>stored.findIndex(r=>r.id===a.id)-stored.findIndex(r=>r.id===b.id));
    if (stored.some(r=>!refs.some(ref=>ref.id===r.id))) throw new ReaderError(409,'关联回复尚未同步');
    if (JSON.stringify(stored)!==JSON.stringify(refs)) atomicJson(join(folder,'question-replies.json'),refs);
    return refs.map(ref=>({...ref,descendantCount:this.descendants(ref.childDocumentId).length,body:this.source(ref.childDocumentId).markdown}));
  }
  private descendants(id:string):string[] {
    return this.children(id).flatMap(child=>[...this.descendants(child.childDocumentId),child.childDocumentId]);
  }
  saveReplies(id: string, data: any) {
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
    for (const item of data.replies) {
      const body = normalizeMarkdown(item.body).trim();
      const key = sha(JSON.stringify([item.questionId, body]));
      const existing = stored.find(reply => reply.id === key);
      if (existing) {
        if (data.sourceId && !existing.sourceId) existing.sourceId = data.sourceId;
        continue;
      }
      stored.push({id:key, questionId:item.questionId, title:item.title, body, sourceId:data.sourceId});
    }
    atomicJson(join(folder, 'question-replies.json'), stored);
    return {replies: this.readReplies(id)};
  }

  document(id: string) {
    const {folder,markdown,documentHash} = this.source(id);
    const metadata = this.json(folder,'document.json');
    return { id,markdown,documentHash,title:this.documentTitle(metadata,markdown),
      ancestors:this.ancestors(id),annotations:this.annotations(id).snapshot,progress:this.progress(id),replies:this.readReplies(id) };
  }
  private documentTitle(metadata: {title?: string} | null, markdown: string) {
    const title = metadata?.title;
    if (title && title !== 'source.md' && title !== '剪贴板回答') return title;
    return /^#{1,6}\s+(.+)$/m.exec(markdown)?.[1]?.replace(/^\*\*|\*\*$/g,'') || '阅读回答';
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
  library() {
    return {documents: this.list(), folders: this.json(this.root, '.library-folders.json') ?? []};
  }
  createFolder(name: unknown) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80)
      throw new ReaderError(400, '文件夹名称须为 1 至 80 个字符');
    if (this.root !== localArchive() && !existsSync(dirname(this.root))) throw new ReaderError(503, '归档文件夹不可用');
    mkdirSync(this.root, {recursive: true});
    const folders = this.json(this.root, '.library-folders.json') ?? [];
    if (folders.some(folder => folder.name.toLowerCase() === name.trim().toLowerCase()))
      throw new ReaderError(409, '文件夹已存在');
    folders.push({id:randomUUID(), name:name.trim()});
    atomicJson(join(this.root, '.library-folders.json'), folders);
    return this.library();
  }
  manageDocument(id: string, action: any) {
    const root = realpathSync(this.root);
    const folder = this.folder(id);
    if (folder !== join(root,id) || lstatSync(join(root,id)).isSymbolicLink() ||
        lstatSync(join(folder,'source.md')).isSymbolicLink())
      throw new ReaderError(403, '无法管理符号链接文档');
    if (action?.op === 'delete') {
      for (const child of this.descendants(id)) rmSync(this.folder(child),{recursive:true});
      rmSync(folder, {recursive:true});
    } else {
      const meta = this.json(folder, 'document.json') ?? {};
      if (action?.op === 'archive' && typeof action.archived === 'boolean') {
        meta.archived = action.archived;
      } else if (action?.op === 'move' && (action.folderId === null ||
          (this.json(this.root,'.library-folders.json') ?? []).some(folder => folder.id === action.folderId))) {
        meta.folderId = action.folderId;
      } else throw new ReaderError(400, '阅读库操作无效');
      atomicJson(join(folder,'document.json'), meta);
    }
    return this.library();
  }
  private libraryReadPercent(folder: string, documentHash: string) {
    try {
      const progress: Progress | null = this.json(folder,'reading-progress.json');
      if (progress?.version !== 2 || progress.documentHash !== documentHash || !progress.blocks) return 0;
      let read = 0;
      let total = 0;
      for (const block of Object.values(progress.blocks)) {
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
  list() {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root).filter(id => /^[a-zA-Z0-9_.-]+$/.test(id) && existsSync(join(this.root,id,'source.md')))
      .sort().reverse().map(id => { try { const {folder,markdown,documentHash} = this.source(id); const meta = this.json(folder,'document.json');
        if (meta?.kind==='reply' || id.startsWith('.stage-')) return null;
        const descendants = this.descendants(id);
        const questionCount = [id,...descendants].reduce((count,key)=>{
          const snapshot=this.json(this.folder(key),'annotations.json')?.snapshot;
          return count+[...(snapshot?.annotations ?? []),...(snapshot?.codeAnnotations ?? [])].filter(a=>a.text || a.comment).length;
        },0);
        return {id,questionCount,replyCount:descendants.length,readPercent:this.libraryReadPercent(folder,documentHash),archived:meta?.archived === true,folderId:meta?.folderId ?? null,title:meta?.title && meta.title !== 'source.md' && meta.title !== '剪贴板回答' ? meta.title : /^#{1,6}\s+(.+)$/m.exec(markdown)?.[1]?.replace(/\*\*/g,'') || '阅读回答'}; } catch {return null;} }).filter(Boolean);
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

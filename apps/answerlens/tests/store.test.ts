import {afterEach,describe,expect,test} from 'bun:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,symlinkSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {ReaderStore,sha,ReaderError,defaultArchive} from '../server/store';
import {normalizeMarkdown} from '../server/normalize';
import {createReaderServer} from '../server/http';

const cleanups:Array<()=>void>=[];
afterEach(()=>{for(const cleanup of cleanups.splice(0).reverse())cleanup();});
function fixture() {
  const folder=mkdtempSync(join(tmpdir(),'answerlens-test-'));cleanups.push(()=>rmSync(folder,{recursive:true,force:true}));
  mkdirSync(join(folder,'OneDrive'));const root=join(folder,'OneDrive','AnswerLens'),state=join(folder,'state');
  const store=new ReaderStore(root,state);const id=store.register('# 标题\n\n段落 **重点**\n\n\\[x_i^2\\]\n',true);
  return {folder,root,state,store,id};
}
const descriptor=(blockId='block-1')=>({blockId,textHash:'a'.repeat(64),textLength:20});

describe('AnswerLens native storage',()=>{
  test('standalone documents link in sequence without becoming child replies', ()=>{
    const {store,id} = fixture();
    const second = store.register('# Chapter 2',true,{previousDocumentId:id});
    const third = store.register('# Chapter 3',true);
    store.manageDocument(second,{op:'sequence',direction:'next',targetId:third});
    expect(store.document(second).sequence).toEqual({previous:{id,title:store.document(id).title},next:{id:third,title:'Chapter 3'}});
    expect(store.document(third).ancestors).toEqual([]);
    expect(()=>store.manageDocument(third,{op:'sequence',direction:'next',targetId:id})).toThrow('不能形成循环');
    expect(()=>store.register('# Duplicate',true,{previousDocumentId:id})).toThrow('先解除');
    store.manageDocument(second,{op:'sequence',direction:'next',targetId:null});
    expect(store.document(third).sequence.previous).toBeUndefined();
    store.manageDocument(id,{op:'delete'});
    expect(store.document(second).sequence.previous).toBeUndefined();
  });
  test('each tree operation scans the archive once and later calls see external changes',()=>{
    const {root,state,id,store}=fixture();
    const unrelated=store.register('# Unrelated',true);
    let scans=0;
    class CountingStore extends ReaderStore {
      protected override scanArchive() {scans++;return super.scanArchive();}
    }
    const indexed=new CountingStore(root,state);
    let parent=id;
    for(let depth=0;depth<30;depth++) {
      const child='reply-depth-'+depth;
      const folder=join(root,child);
      mkdirSync(folder);
      writeFileSync(join(folder,'source.md'),'Reply '+depth);
      writeFileSync(join(folder,'document.json'),JSON.stringify({
        kind:'reply',rootId:id,parentDocumentId:parent,parentQuestionId:'question',replyId:child,
      }));
      parent=child;
    }
    expect(indexed.document(id).replies[0].descendantCount).toBe(29);
    expect(scans).toBe(1);
    rmSync(join(root,parent),{recursive:true});
    expect(indexed.list().find(item=>item?.id===id)?.replyCount).toBe(29);
    expect(scans).toBe(2);
    expect(indexed.manageDocument(id,{op:'delete'}).documents.map(item=>item?.id)).toEqual([unrelated]);
    expect(scans).toBe(3);
  });

  test('a clean install uses the local archive and a single existing OneDrive archive is reused',()=>{
    const {folder} = fixture();
    const local = join(folder,'Library','Application Support','AnswerLens','Archive');
    const cloud = join(folder,'Library','CloudStorage');
    const existing = join(cloud,'OneDrive-Work','AnswerLens');
    expect(defaultArchive(folder)).toBe(local);
    mkdirSync(existing,{recursive:true});
    expect(defaultArchive(folder)).toBe(existing);
    mkdirSync(join(cloud,'OneDrive-Personal','AnswerLens'),{recursive:true});
    expect(defaultArchive(folder)).toBe(local);
    rmSync(join(cloud,'OneDrive-Personal'),{recursive:true});
    mkdirSync(local,{recursive:true});
    expect(defaultArchive(folder)).toBe(local);
  });
  test('new import normalizes Markdown and reopens without duplicates, including legacy paths',()=>{
    const {folder,root,store,id}=fixture();const source=join(root,id,'source.md');
    expect(readFileSync(source,'utf8')).toContain('$$\nx_i^2\n$$');
    expect(store.register(source)).toBe(id);
    expect(store.register(join(folder,'OneDrive','Plannotator',id,'source.md'))).toBe(id);
    expect(store.list()).toHaveLength(1);
    const original=join(folder,'中文 $(whoami).md');writeFileSync(original,'\\(x_i\\)');
    const second=store.register(original);expect(store.register(original,false,{reuseOriginal:true})).toBe(second);expect(second).not.toBe(id);expect(readFileSync(original,'utf8')).toBe('\\(x_i\\)');
  });
  test('legacy folders, import destinations and interrupted library changes recover',()=>{
    const {root,state,store,id} = fixture();
    writeFileSync(join(root,'.library-folders.json'),JSON.stringify([{id:'legacy',name:'Legacy'}]));
    expect(store.library().folders[0]).toMatchObject({id:'legacy',parentId:null,order:0});
    const imported=store.register('# Draft',true,{folderId:'legacy',title:'Saved title'});
    expect(store.library().documents.find(item=>item?.id===imported)).toMatchObject({folderId:'legacy',title:'Saved title'});
    expect(()=>store.register('# Draft',true,{folderId:'missing'})).toThrow(ReaderError);
    const journal=join(root,'.library-operation.json');
    writeFileSync(journal,JSON.stringify({documents:[[id,{archived:true}],[imported,{folderId:null}]],folders:[]}));
    const reopened=new ReaderStore(root,state);
    expect(reopened.library().documents.find(item=>item?.id===id)?.archived).toBe(true);
    expect(reopened.library().documents.find(item=>item?.id===imported)?.folderId).toBeNull();
    expect(reopened.library().folders).toEqual([]);
    expect(existsSync(journal)).toBe(false);
  });
  test('library classification and archive persist, and deletion removes only the managed copy',()=>{
    const {folder,root,state,store,id} = fixture();
    const original = join(folder, 'original.md');
    writeFileSync(original, '# Original');
    const managed = store.register(original);
    const {folders:[category]} = store.createFolder('Course notes');
    expect(store.library().documents.find(item=>item?.id===id)).toMatchObject({archived:false,folderId:null});
    const child = store.manageFolder({op:'create',name:'Nested',parentId:category.id}).folders.find(folder=>folder.name==='Nested')!;
    expect(()=>store.manageFolder({op:'move',id:category.id,parentId:child.id})).toThrow(ReaderError);
    store.manageDocuments({op:'move',ids:[managed],folderId:child.id});
    store.manageFolder({op:'delete',id:child.id});
    expect(store.list().find(item=>item?.id===managed)?.folderId).toBe(category.id);
    store.recordOpen(managed);
    expect(store.list().find(item=>item?.id===managed)?.lastOpenedAt).toBeTruthy();
    const originalDocument = store.document(managed);
    expect(()=>store.manageDocument(managed,{op:'rename',title:'  '})).toThrow(ReaderError);
    store.manageDocument(managed,{op:'rename',title:'  自定义标题  '});
    expect(store.document(managed)).toMatchObject({title:'自定义标题',documentHash:originalDocument.documentHash});
    expect(store.list().find(item=>item?.id===managed)?.title).toBe('自定义标题');
    store.manageDocument(managed,{op:'move',folderId:category.id});
    store.manageDocument(managed,{op:'archive',archived:true});
    const reopened = new ReaderStore(root,state);
    expect(reopened.library().documents.find(item=>item?.id===managed)).toMatchObject({archived:true,folderId:category.id});
    expect(reopened.document(managed).markdown).toBe('# Original');
    reopened.manageDocument(managed,{op:'archive',archived:false});
    symlinkSync(join(root,managed),join(root,'alias'));
    expect(()=>reopened.manageDocument('alias',{op:'delete'})).toThrow(ReaderError);
    rmSync(join(root,'alias'));
    expect(reopened.library().documents.find(item=>item?.id===managed)).toMatchObject({archived:false,folderId:category.id});
    reopened.manageDocument(managed,{op:'delete'});
    expect(existsSync(join(root,managed))).toBe(false);
    expect(readFileSync(original,'utf8')).toBe('# Original');
    expect(reopened.document(id).markdown).toContain('段落');
    reopened.manageDocument(id,{op:'archive',archived:true});
    reopened.manageDocument(id,{op:'delete'});
    expect(reopened.library().documents).toHaveLength(0);
  });
  test('library progress counts unread blocks and ignores progress for an older source',()=>{
    const {store,root,id} = fixture();
    const documentHash = store.document(id).documentHash;
    const first = descriptor('block-0');
    const second = {...descriptor('block-1'),textLength:60};
    store.progress(id,{op:'load',documentHash,descriptors:[first,second]});
    store.progress(id,{op:'mark',documentHash,isRead:true,changes:[{...first,start:0,end:20}]});
    expect(store.list()[0]?.readPercent).toBe(25);
    writeFileSync(join(root,id,'source.md'),'# Updated source');
    expect(store.list()[0]?.readPercent).toBe(0);
  });
  test('archived notation blocks do not dilute library reading progress',()=>{
    const {store,root,id}=fixture();
    writeFileSync(join(root,id,'source.md'),'# Body\n\n### Notation Table\n| Symbol | Meaning |\n| --- | --- |\n| x | value |');
    const doc=store.document(id);
    expect(doc.markdown).toBe('# Body');
    expect(doc.notation).toContain('value');
    const body=descriptor('block-0'), table=descriptor('block-2');
    store.progress(id,{op:'load',documentHash:doc.documentHash,descriptors:[body,table]});
    store.progress(id,{op:'mark',documentHash:doc.documentHash,isRead:true,changes:[{...body,start:0,end:20}]});
    store.progress(id,{op:'load',documentHash:doc.documentHash,descriptors:[body]});
    expect(store.list()[0]?.readPercent).toBe(100);
  });
  test('normalizer retains code, repairs escaped math, and is idempotent',()=>{
    const value='## **标题**\n\n\\\\[ \\sum\\_{i} x_i \\\\]\n\n`\\(literal\\)`\n```tex\n\\[literal\\]\n```\n';
    const normalized=normalizeMarkdown(value);
    expect(normalized).toContain('## 标题\n');expect(normalized).toContain('$$\n\\sum_{i} x_i\n$$');
    expect(normalized).toContain('`\\(literal\\)`');expect(normalized).toContain('```tex\n\\[literal\\]\n```');
    expect(normalizeMarkdown(normalized)).toBe(normalized);
  });
  test('display math cannot consume delimiters from later inline math',()=>{
    const body = String.raw`\begin{aligned} [(C\circ P)V_n]\(i) &= 1\end{aligned}`;
    const inline = '假设对每一个状态 ' + String.raw`\\(i\\)` + '，都能够独立采样';
    const expected = [
      '$$', String.raw`\begin{aligned} [(C\circ P)V_n](i) &= 1\end{aligned}`, '$$', '',
      '假设对每一个状态 $i$，都能够独立采样',
    ].join('\n');
    for (const [open, close] of [['$$', '$$'], ['\\[', '\\]'], ['\\\\[', '\\\\]']]) {
      const source = [open, body, close, '', inline].join('\n');
      expect(normalizeMarkdown(source)).toBe(expected);
      expect(normalizeMarkdown(expected)).toBe(expected);
    }
  });
  test('interval edits merge and split while preserving other windows and legacy records',()=>{
    const {store,id,root}=fixture();const hash=store.document(id).documentHash;
    writeFileSync(join(root,id,'reading-progress.json'),JSON.stringify({version:1,documentHash:hash,readBlocks:['block-2']}));
    let progress=store.progress(id,{descriptors:[descriptor(),descriptor('block-2')]});
    expect(progress.blocks['block-2'].readRanges).toEqual([[0,20]]);
    const mark=(start:number,end:number,isRead=true,blockId='block-1')=>store.progress(id,{documentHash:hash,op:'mark',isRead,changes:[{...descriptor(blockId),start,end}]});
    mark(2,6);mark(5,10);progress=mark(4,8,false);
    expect(progress.blocks['block-1'].readRanges).toEqual([[2,4],[8,10]]);
    expect(progress.blocks['block-2'].readRanges).toEqual([[0,20]]);
    expect(()=>mark(-1,5)).toThrow();
    expect(()=>store.progress(id,{documentHash:'b'.repeat(64)})).toThrow();
  });
  test('full annotation objects auto-restore, independent upserts merge, deletion persists',()=>{
    const {store,id}=fixture(),hash=store.document(id).documentHash;
    const a={id:'a',type:'COMMENT',text:'why?',originalText:'段落',startMeta:{parentTagName:'P',parentIndex:0,textOffset:0}};
    store.saveAnnotation(id,{op:'upsert',documentHash:hash,annotation:a});
    store.saveAnnotation(id,{op:'upsert',documentHash:hash,annotation:{...a,id:'b',text:'second'}});
    expect(store.document(id).annotations.annotations).toEqual([a,{...a,id:'b',text:'second'}]);
    store.saveAnnotation(id,{op:'delete',documentHash:hash,id:'a'});
    expect(store.document(id).annotations.annotations.map((a:any)=>a.id)).toEqual(['b']);
    store.saveAnnotation(id,{op:'delete',documentHash:hash,id:'b'});
    expect(store.document(id).annotations.annotations).toEqual([]);
  });
  test('older feedback is recovered and changed source retains notes as global comments',()=>{
    const {store,id,root,state}=fixture(),folder=join(root,id);
    writeFileSync(join(folder,'feedback.json'),JSON.stringify({feedback:'I have 1 piece of feedback:\n\n## 1. (line 3) Feedback on: "段落"\n> 为什么\n'}));
    let doc=store.document(id);expect(doc.annotations.annotations).toHaveLength(1);
    writeFileSync(join(folder,'source.md'),'# 改过的正文\n\n新内容');doc=store.document(id);
    expect(doc.annotations.annotations[0].type).toBe('GLOBAL_COMMENT');expect(doc.annotations.annotations[0].text).toBe('为什么');
    expect(readdirSync(join(state,'backups')).length).toBeGreaterThan(0);
  });
  test('path escapes and symlinked state are refused without touching external data',()=>{
    const {store,id,root,folder}=fixture();expect(()=>store.document('../secret')).toThrow();
    const outside=join(folder,'outside.json');writeFileSync(outside,'external');
    symlinkSync(outside,join(root,id,'annotations.json'));
    expect(()=>store.document(id)).toThrow();expect(readFileSync(outside,'utf8')).toBe('external');
  });
  test('authenticated HTTP exposes only native reader endpoints and validates origins',async()=>{
    const {store,id}=fixture();const app=createReaderServer({store,port:0,key:'test-local-key',html:'<title>AnswerLens</title><meta content="__ANSWERLENS_TOKEN__">',idleMs:Infinity});
    cleanups.push(()=>app.stop());const base=`http://127.0.0.1:${app.server.port}`;
    expect((await fetch(base+'/api/reader/health').then(r=>r.json())).service).toBe('answerlens');
    expect((await fetch(base+`/api/reader/documents/${id}`)).status).toBe(403);
    const headers={'X-AnswerLens-Key':'test-local-key'};
    const relationships=base+'/api/reader/library/relationships';
    expect((await fetch(relationships)).status).toBe(403);
    const relationData=await fetch(relationships,{headers}).then(r=>r.json());
    expect(relationData.groups[0].rows[0].id).toBe(id);
    expect((await fetch(base+'/api/reader/keepalive')).status).toBe(403);
    expect((await fetch(base+'/api/reader/keepalive',{headers})).status).toBe(204);
    const doc=await fetch(base+`/api/reader/documents/${id}`,{headers}).then(r=>r.json());expect(doc.id).toBe(id);
    expect((await fetch(base+'/api/reader/documents',{headers:{...headers,Origin:'https://example.com'}})).status).toBe(403);
    expect((await fetch(base+'/api/plan',{headers})).status).toBe(404);
    expect((await fetch(base+'/api/draft',{headers})).status).toBe(404);
    const page=await fetch(base+'/reader/'+id);expect((await page.text())).toContain('test-local-key');
    expect(page.headers.get('set-cookie')).toContain('SameSite=Strict');
  });
});

test('structured replies follow stable IDs and deduplicate after archiving', async () => {
  const {splitReplies, replyMarker} = await import('../src/replies.js');
  const {store,id}=fixture();
  const documentHash=store.document(id).documentHash;
  for (const key of ['a','b']) store.saveAnnotation(id,{op:'upsert',documentHash,
    annotation:{id:key,type:'COMMENT',text:key,originalText:''}});
  const second = replyMarker(id,'b');
  const first = replyMarker(id,'a');
  const markdown = ['## '+second+' 第二问','### 推导','$$','x=1','$$','```md','## '+first+' 示例','```',
    '## **'+first+' 第一问**','正文','## 问题 3：旧回复','手动配对'].join('\n');
  const replies=splitReplies(markdown,id,['a','b']);
  expect(replies.map(reply=>reply.questionId)).toEqual(['b','a','']);
  expect(replies[0].body).toContain('## '+first+' 示例');
  expect(replies[0].body).toContain('### 推导');
  expect(replies[1].title).toBe('第一问');
  expect(splitReplies(markdown,'other',['a','b']).every(reply=>!reply.questionId)).toBe(true);
  expect(splitReplies(markdown+'\n## '+first+' 重复\n正文',id,['a','b']).filter(reply=>reply.questionId==='a')).toHaveLength(0);
  const data={documentHash,replies:replies.slice(0,2)};
  store.saveReplies(id,data);
  store.saveReplies(id,data);
  expect(store.document(id).replies).toHaveLength(2);
  expect(()=>store.saveReplies(id,{...data,replies:[{...replies[0],questionId:'deleted'}]})).toThrow();
  expect(store.document(id).replies).toHaveLength(2);
  const result=store.saveReplies(id,{documentHash,replies:[{questionId:'a',title:'',body:'## 回答标题\n\n正文'}]});
  expect(result.replies.at(-1)?.title).toBe('回答标题');
  expect(store.document(result.replies.at(-1)!.childDocumentId).title).toBe('回答标题');

});

test('library relationships preserve chapters across a hidden chapter and nest replies',()=>{
  const {root,store,id}=fixture();
  const second=store.register('# Hidden',true,{previousDocumentId:id});
  const folder=store.createFolder('Other').folders[0].id;
  const third=store.register('# Third',true,{previousDocumentId:second,folderId:folder});
  store.manageDocument(second,{op:'archive',archived:true});
  const standalone=store.register('# Standalone',true);
  const addReply=(name:string,parentDocumentId:string)=>{
    mkdirSync(join(root,name));
    writeFileSync(join(root,name,'source.md'),'# '+name);
    writeFileSync(join(root,name,'document.json'),JSON.stringify({kind:'reply',parentDocumentId}));
  };
  addReply('reply-first',id);
  addReply('reply-nested','reply-first');
  addReply('reply-hidden',second);
  addReply('reply-orphan','missing');
  const {groups}=store.libraryRelationships();
  expect(groups.find(group=>group.related)?.rows.map(row=>[row.id,row.depth])).toEqual([
    [id,0],['reply-first',1],['reply-nested',2],[third,0],
  ]);
  expect(groups.filter(group=>!group.related).flatMap(group=>group.rows.map(row=>row.id))).toEqual([standalone]);
});

test('marked diagram source imports as Mermaid before math and notation extraction',async()=>{
  const {store}=fixture();
  const {splitReplies}=await import('../src/replies.js');
  const diagram=['[[ANSWERLENS-MERMAID]]','flowchart TD','  A["开始"] --> B["结束"]','[[/ANSWERLENS-MERMAID]]'].join('\n');
  const fenced=diagram.replace('[[ANSWERLENS-MERMAID]]','```mermaid').replace('[[/ANSWERLENS-MERMAID]]','```');
  const notation='### Notation Table\n| Symbol | Meaning |\n| --- | --- |\n| x | value |';
  const source=[diagram,'Formula \\(x\\).',diagram,notation].join('\n\n');
  const doc=store.document(store.register(source,true));
  expect(doc.markdown).toBe([fenced,'Formula $x$.',fenced].join('\n\n'));
  expect(doc.notation).toContain('value');
  expect(normalizeMarkdown(fenced)).toBe(fenced);
  for (const raw of [
    '[[ANSWERLENS-MERMAID]]\nflowchart TD',
    '[[ANSWERLENS-MERMAID]]\n\n[[/ANSWERLENS-MERMAID]]',
    '[[ANSWERLENS-MERMAID]]\n'+diagram+'\n[[/ANSWERLENS-MERMAID]]',
    '```text\n'+diagram+'\n```',
  ]) expect(normalizeMarkdown(raw)).toBe(raw);
  const replies=splitReplies('## [AL:doc:q] Reply\n'+diagram.replace('flowchart TD','flowchart TD\n## Not a reply heading'),'doc',['q']);
  expect(replies).toHaveLength(1);
  expect(replies[0]?.body).toContain('```mermaid\nflowchart TD\n## Not a reply heading');
});

test('ChatGPT hard breaks in diagram source render for new and previously archived answers',()=>{
  const {store,root,id}=fixture();
  const raw=['[[ANSWERLENS-MERMAID]]','flowchart TD','  A["开始"] --> B["结束"]','[[/ANSWERLENS-MERMAID]]'].join('\\\r\n');
  const expected=['```mermaid','flowchart TD','  A["开始"] --> B["结束"]','```'].join('\r\n');
  expect(normalizeMarkdown(raw)).toBe(expected);
  const archived=join(root,id,'source.md');
  writeFileSync(archived,raw);
  const doc=store.document(id);
  expect(doc.markdown).toBe(expected);
  expect(doc.documentHash).toBe(sha(raw));
  expect(readFileSync(archived,'utf8')).toBe(raw);
});

test('clipboard space entities are decoded only in Mermaid indentation',()=>{
  const {store,root,id}=fixture();
  const diagram='flowchart TD\n&#x20;   A["keep &#x20; here"] --> B["结束"]\n  &#32;B --> C';
  const normalized='flowchart TD\n    A["keep &#x20; here"] --> B["结束"]\n   B --> C';
  const marked='[[ANSWERLENS-MERMAID]]\n'+diagram+'\n[[/ANSWERLENS-MERMAID]]';
  const fenced='```mermaid\n'+diagram+'\n```';
  const expected='```mermaid\n'+normalized+'\n```';
  const unrelated='```text\n&#x20; untouched\n```';
  expect(normalizeMarkdown(marked)).toBe(expected);
  expect(normalizeMarkdown(unrelated+'\n\n'+fenced)).toBe(unrelated+'\n\n'+expected);
  const file=join(root,id,'source.md');
  writeFileSync(file,fenced);
  expect(store.document(id).markdown).toBe(expected);
  expect(readFileSync(file,'utf8')).toBe(fenced);
});

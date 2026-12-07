import type {Translate} from './i18n';
import React, {useState} from 'react';
import {api} from './api';
import {splitReplies} from './replies.js';

type DraftReply = {title: string; body: string; questionId: string};
type Props = {
  t: Translate;
  doc: {id: string; documentHash: string};
  documents: {id: string; title: string}[];
  questions: {id: string; text?: string}[];
  questionId?: string;
  onSaved: (replies: any[]) => void;
  onClose: () => void;
};

export function ReplyImport({t, doc, documents, questions, questionId, onSaved, onClose}: Props) {
  const [text, setText] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [draft, setDraft] = useState<DraftReply[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = questionId
    ? (text.trim() ? [{questionId, title: '', body: text.trim()}] : [])
    : draft.filter(reply => reply.questionId);
  function matchReplies(markdown: string) {
    const sections = markdown.trim() ? splitReplies(markdown, doc.id, questions.map(question => question.id)) : [];
    setDraft(sections);
    setStatus(sections.length ? '请核对配对。未指定疑问的段落会跳过。'
      : markdown.trim() ? '没有找到带关联标记或「问题 1」格式的二级标题。' : '');
  }

  async function changeSource(nextSourceId: string) {
    setSourceId(nextSourceId);
    if (!nextSourceId) {
      matchReplies(text);
      return;
    }
    setBusy(true);
    setDraft([]);
    setStatus('正在载入回复…');
    try {
      const source = await api('/documents/' + encodeURIComponent(nextSourceId));
      matchReplies(source.notation ? source.markdown+'\n\n### Notation Table\n'+source.notation : source.markdown);
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const result = await api(`/documents/${doc.id}/replies`, {
        documentHash: doc.documentHash, replies: selected, ...(sourceId ? {sourceId} : {}),
      });
      onSaved(result.replies);
      onClose();
    } catch (error) {
      setStatus('保存失败 · ' + (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="composer reply-import" aria-label={t(questionId ? "添加回答" : "导入回复")}>
    {!questionId && <><label htmlFor="reply-source">{t("回复来源")}</label>
    <select id="reply-source" value={sourceId} disabled={busy} onChange={event=>changeSource(event.currentTarget.value)}>
      <option value="">{t("粘贴 ChatGPT 回复")}</option>
      {documents.filter(item=>item.id!==doc.id).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
    </select></>}
    {!sourceId && <textarea aria-label={t(questionId ? "回答内容" : "ChatGPT 回复 Markdown")} value={text} disabled={busy} onChange={event=>{
      const markdown = event.currentTarget.value;
      setText(markdown);
      if (!questionId) matchReplies(markdown);
    }} placeholder={t(questionId ? "输入或粘贴回答（支持 Markdown）" : "粘贴 ChatGPT 回复的 Markdown")}/>}
    <div className="line">
      <button disabled={busy} onClick={onClose}>{t("取消")}</button>
    </div>
    <p role="status">{t(status)}</p>
    {draft.map((reply, index)=><section key={index} className="reply-preview">
      <details><summary>{reply.title || t('回复') + ' ' + (index + 1)}</summary><pre>{reply.body}</pre></details>
      <select aria-label={t('关联疑问') + ' ' + (index + 1)} disabled={busy} value={reply.questionId} onChange={event=>{
        const questionId = event.target.value;
        setDraft(items=>items.map((item, i)=>i===index ? {...item, questionId} : item));
      }}>
        <option value="">{t("选择疑问或跳过")}</option>
        {questions.map(question=><option key={question.id} value={question.id}>{question.text}</option>)}
      </select>
    </section>)}
    {(questionId || draft.length > 0) && <button className="primary" disabled={busy || !selected.length} onClick={save}>{questionId ? t("保存回答") : t("保存回复") + " (" + selected.length + ")"}</button>}
  </section>;
}

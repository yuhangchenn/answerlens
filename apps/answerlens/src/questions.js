import {replyMarker} from './replies.js';
function questionQuote(annotation, markdown = '', blocks = []) {
    if (typeof annotation.sectionQuote === 'string' && annotation.sectionQuote.trim()) {
      return {original: annotation.sectionQuote, formulas: []};
    }
    const lines = markdown.split('\n');
    const byId = new Map(blocks.map(block => [block.id, block]));
      const quote=typeof annotation.originalText==='string' ? annotation.originalText.trim() :
        typeof annotation.selectedText==='string' ? annotation.selectedText.trim() : '';
      const targets = Array.isArray(annotation.mathTargets) ? annotation.mathTargets.filter(target => target?.tex?.trim()) : [];
      const block = byId.get(annotation.blockId);
      const source = block => block?.startLine > 0
        ? lines.slice(block.startLine - 1, block.startLine - 1 + (block.sourceLineCount ?? block.content?.split('\n').length ?? 1)).join('\n') : '';
      const mathSource = target => {
        const raw = source(byId.get(target.blockId));
        const matches = raw.match(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([^\n]*?\\\)|\$[^$\n]+\$/g) || [];
        return matches.find(formula => formula.replace(/^(?:\$\$?|\\[[(])|(?:\$\$?|\\[\])])$/g, '').trim() === target.tex.trim())
          || (target.displayMode ? '$$\n' + target.tex + '\n$$' : '$' + target.tex + '$');
      };
      const selectedBlocks = (annotation.quoteBlockIds || [annotation.blockId]).map(id => byId.get(id)).filter(Boolean);
      const anchors = [...selectedBlocks, ...targets.map(target => byId.get(target.blockId))]
        .filter(block => block?.startLine > 0);
      const rawSelection = anchors.length ? lines.slice(
        Math.min(...anchors.map(block => block.startLine)) - 1,
        Math.max(...anchors.map(block => block.startLine - 1 + (block.sourceLineCount ?? block.content?.split('\n').length ?? 1)))
      ).join('\n') : '';
      const containsMath = selectedBlocks.some(block => block.type === 'math') ||
        /\$[^$\n]+\$|\\\(|\\\[/.test(rawSelection);
      const original = ((targets.length || containsMath) && (rawSelection || source(block))) || quote || annotation.previousQuote || '';
      const formulas = [...new Set(targets.map(mathSource))].filter(formula => !original.includes(formula));
  return { original, formulas };
}


const standardDetailLevel = 2;
const answerDetailLevels = [
  {label: '极简', instruction: '每问用一两句话直接给出结论，只保留不可缺少的理由。'},
  {label: '简要', instruction: '每问给出结论和关键理由，略去次要细节，只在必要时列出核心公式。'},
  {label: '标准', instruction: ''},
  {label: '详细', instruction: '每问解释背景和关键推导步骤，说明假设，并在有帮助时补一个例子。'},
  {label: '深入', instruction: '每问给出完整推导，解释各步依据和适用条件，并讨论有助于理解的例子或边界情况。'},
];

const englishDetail = [
  'Give the conclusion in one or two sentences per question, with only the essential reasoning.',
  'Give the conclusion and key reasons. Include core equations only where needed.',
  '',
  'Explain the background, assumptions, and key steps. Add an example when helpful.',
  'Give the full derivation and explain the justification and conditions for each step. Discuss helpful examples or edge cases.',
];

  function formatQuestions(snapshot, markdown = '', blocks = [], documentId = '', detail = standardDetailLevel, replyLanguage = 'zh-CN', interfaceLanguage = 'zh-CN', customInstruction = '') {
    const english = interfaceLanguage === 'en';
    const notes=[],seen=new Set();
    for (const annotation of [...(Array.isArray(snapshot?.annotations) ? snapshot.annotations : []),
                               ...(Array.isArray(snapshot?.codeAnnotations) ? snapshot.codeAnnotations : [])]) {
      if (!annotation || annotation.type==='DELETION') continue;
      const question=typeof annotation.text==='string' ? annotation.text.trim() :
        typeof annotation.comment==='string' ? annotation.comment.trim() : '';
      if (!question || (annotation.id && seen.has(annotation.id))) continue;
      if (annotation.id) seen.add(annotation.id);
      const {original, formulas} = questionQuote(annotation, markdown, blocks);
      const marker = documentId && annotation.id ? replyMarker(documentId, annotation.id) : '';
      const parts=[`### ${english ? 'Question' : '问题'} ${notes.length+1}${marker ? ' ' + marker : ''}`];
      if (original) parts.push((english ? 'Excerpt:' : '原文：')+'\n'+original.split(/\r?\n/).map(line=>'> '+line).join('\n'));
      else parts.push(english ? 'About the entire answer:' : '针对整段回答：');
      if (formulas.length) parts.push((english ? 'Relevant equations:' : '涉及的公式：')+'\n\n'+formulas.join('\n\n'));
      parts.push((english ? 'My question:' : '我的疑问：')+'\n'+question);notes.push(parts.join('\n\n'));
    }
    const intro = english
      ? 'These are my questions about the current document. Use the quoted excerpts and answer in order.'
      : '以下是我阅读当前文档时的疑问。请结合引用的原文，按顺序回答。';
    const replyInstruction = english
      ? (replyLanguage === 'en' ? 'Please answer every question in English.' : 'Please answer every question in Simplified Chinese.')
      : (replyLanguage === 'en' ? '请用英文回答每道问题。' : '请用中文回答每道问题。');
    const instruction = detail === standardDetailLevel ? '' :
      customInstruction.trim() || defaultDetailInstruction(detail, interfaceLanguage);
    const detailInstruction = instruction ? [(english ? 'Level of detail: ' : '回答详略：') + instruction] : [];
    const format = english
      ? 'Return Markdown. Start each answer with a level-two heading such as ## [AL:document-id:question-id] Short title. Copy the matching [AL:…] marker exactly and use it once. Use level-three or deeper headings within an answer. Preserve equations and code blocks. Do not wrap the entire reply in a code fence.'
      : '请直接输出 Markdown。每道回答使用二级标题，格式为「## [AL:原文ID:疑问ID] 简短题目」，逐字照抄对应疑问的完整 [AL:…] 标记，每个标记只出现一次。正文中的小标题使用三级或更深的标题，保留 Markdown 公式和代码块。不要把整篇回答放进代码块。';
    return {count:notes.length,text:notes.length ?
      [intro, replyInstruction, ...detailInstruction, ...(documentId ? [format] : []), notes.join('\n\n---\n\n')].join('\n\n') : ''};
  }

function defaultDetailInstruction(level, language) {
  return language === 'en' ? englishDetail[level] ?? englishDetail[standardDetailLevel] :
    (answerDetailLevels[level] ?? answerDetailLevels[standardDetailLevel]).instruction;
}

export {standardDetailLevel, defaultDetailInstruction, answerDetailLevels, formatQuestions, questionQuote};

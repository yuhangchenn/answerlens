import {useEffect, useRef, useState} from 'react';
import type {ReadingKeys} from './useReading';

const storageKey = 'answerlens-next-reading-tip';

const formatPrompt = {
  zh: `请用 Markdown 回答，并遵循以下格式：

1. 需要引用的独立公式用 $$…$$ 包裹，在公式内加 \\tag{编号}，例如 \\tag{3.2}。沿用原文已有的编号，正文引用写成「公式 (3.2)」或「Eq. (3.2)」。
2. 在全文末尾加标题 ### Notation Table，下面放两列 Markdown 表格，表头为 Symbol 和 Meaning。每行用 $…$ 包裹一个符号，并简述它在本文中的含义。`,
  en: `Answer in Markdown and follow these formatting rules:

1. Put each display equation you reference inside $$…$$ and add \\tag{number}, for example \\tag{3.2}. Keep existing source numbers and refer to them in the text as Eq. (3.2).
2. End the answer with a ### Notation Table heading followed by a two-column Markdown table with the headers Symbol and Meaning. Wrap each symbol in $…$ and explain what it means in this answer.`,
};

function tips(keys: ReadingKeys) {
  const advance = keys.advance.toUpperCase();
  const previous = keys.previous.toUpperCase();
  const nextUnread = keys.nextUnread.toUpperCase();
  return [
    [`按 ${advance} 将当前块标为已读并前进，按 ${previous} 后退。到达章末或章首时，同一个键可以切换到相邻章节。`, `Press ${advance} to mark the current block read and move forward, or ${previous} to move back. At a chapter boundary, the same key opens the adjacent chapter.`],
    [`按 ${nextUnread} 跳到后面的第一个未读块。`, `Press ${nextUnread} to jump to the next unread block.`],
    ['读完一节后，点正文左侧的勾。正文标题和目录中的对应标题会同步变色。', 'Click the checkmark to the left of the text when you finish a section. Its heading and Contents entry update together.'],
    ['只读懂一部分时，选中那段文字，再点「标记已读」。', 'If you understand part of a passage, select that text and choose Mark as read.'],
    ['卡在一句话或一个公式时，选中它并点「添加疑问」，下次可以直接回到那里。', 'Select a sentence or equation and add a question so you can return to that exact spot.'],
    ['勾选几个相关疑问，一次复制到原来的 AI 对话中，连同原文和公式一起发出。', 'Select related questions and copy them into the original AI conversation with their excerpts and equations.'],
    ['把左侧目录里的标题拖到右栏，就能边读正文，边回顾对应章节。', 'Drag a heading from Contents into the right pane to review that section alongside the main text.'],
    ['在符号表里输入 \\alpha 或 x_i，即可按 LaTeX 代码筛选符号和释义。', 'Type \\alpha or x_i in the notation table search to filter symbols and meanings by LaTeX source.'],
    ['在阅读快捷键设置里开启「跟随阅读光标」。光标移出设定的阅读范围时，页面才会跟着滚动。', 'Enable Follow reading cursor in the reading shortcut settings. The page scrolls when the cursor moves outside your configured reading range.'],
    ['用「粘贴添加下一篇」把同一主题的续篇接起来，下次可以顺着读。', 'Use Paste to add next chapter to link a follow-up and read the two in sequence.'],
    ['在设置的「配色」里分别调整已读和未读颜色，选一组容易区分的颜色。', 'Customize the read and unread colors in Appearance so you can tell them apart at a glance.'],
    ['在右栏点「导入回复」，粘贴 AI 的回答并关联到原来的疑问。', 'Choose Import reply in the right pane, then paste the AI answer and link it to the original question.'],
    ['在设置里开启「自定义回答详细度」，编辑每个档位的提示词。比如让简短档先给结论，再举一个例子。', 'Enable Customize reply detail in settings to edit the prompt for each level. For example, ask the brief level to lead with the conclusion and give one example.'],
    ['把一个 PDF 从 Finder 拖进右侧疑问栏，边看回答，边查原文。', 'Drag a PDF from Finder into the right pane to consult the original as you read the answer.'],
    ['发问时附上格式提示词，让 AI 的回答带有可搜索的符号表和可跳转的公式引用。', 'Add the formatting prompt to your request so the answer includes a searchable notation table and clickable equation references.'],
  ];
}

export function ReadingTip({english, keys}: {english: boolean; keys: ReadingKeys}) {
  const entries = tips(keys);
  const [index, setIndex] = useState(0);
  const initialized = useRef(false);
  const [copyResult, setCopyResult] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    try {
      const next = Number(localStorage.getItem(storageKey));
      const current = Number.isInteger(next) && next >= 0 && next < entries.length ? next : 0;
      setIndex(current);
      localStorage.setItem(storageKey, String((current + 1) % entries.length));
    } catch {
      // The first tip is still available when browser storage is disabled.
    }
  }, [entries.length]);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(english ? formatPrompt.en : formatPrompt.zh);
      setCopyResult('copied');
    } catch {
      setCopyResult('failed');
    }
  }

  return <aside className="chapter-tip" aria-label={english ? 'Reading tip' : '阅读提示'}>
    <p>{entries[index][english ? 1 : 0]}</p>
    {index === entries.length - 1 && <>
      <button type="button" onClick={copyPrompt}>{english ? 'Copy formatting prompt' : '复制格式提示词'}</button>
      {copyResult && <span role="status">{copyResult === 'copied'
        ? (english ? 'Copied' : '已复制')
        : (english ? 'Could not copy' : '复制失败')}</span>}
    </>}
  </aside>;
}

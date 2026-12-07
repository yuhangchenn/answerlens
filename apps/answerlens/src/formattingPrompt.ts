export const formattingRules = [
  {id:'equations', label:{zh:'公式编号与引用', en:'Equation numbering and references'}, text:{
    zh: `行内公式用 \\(…\\) 包裹。需要引用的独立公式用 \\[…\\] 包裹，在公式内加 \\tag{编号}，例如 \\tag{3.2}。沿用原文已有的编号，正文引用写成「公式 (3.2)」或「Eq. (3.2)」。`,
    en: `Use \\(…\\) for inline math. Put each display equation you reference inside \\[…\\] and add \\tag{number}, for example \\tag{3.2}. Keep existing source numbers and refer to them in the text as Eq. (3.2).`,
  }},
  {id:'notation', label:{zh:'符号表', en:'Notation table'}, text:{
    zh: `在全文末尾加标题 ### Notation Table，下面放两列 Markdown 表格，表头为 Symbol 和 Meaning。每行用 \\(…\\) 包裹一个符号，并简述它在本文中的含义。`,
    en: `End the answer with a ### Notation Table heading followed by a two-column Markdown table with the headers Symbol and Meaning. Wrap each symbol in \\(…\\) and explain what it means in this answer.`,
  }},
  {id:'diagrams', label:{zh:'Mermaid 图表', en:'Mermaid diagrams'}, text:{
    zh: `流程、分支或概念关系用图更清楚时，在相关段落后输出 Mermaid 源码。用独占一行的 [[ANSWERLENS-MERMAID]] 和 [[/ANSWERLENS-MERMAID]] 包住源码，逐行保留换行。直接输出标记和源码，不加 Markdown 代码围栏。节点标签简短，没有适合画图的内容就省略。`,
    en: `If a process, decision, or relationship is clearer as a diagram, put Mermaid source after the relevant paragraph. Put [[ANSWERLENS-MERMAID]] and [[/ANSWERLENS-MERMAID]] on their own lines around the source, preserving its line breaks. Output the markers and source as plain text without a Markdown code fence. Use short node labels. Skip diagrams when they add no clarity.`,
  }},
] as const;

export function formattingPrompt(language: 'zh'|'en', selected: readonly string[] = formattingRules.map(rule=>rule.id)) {
  const rules = formattingRules.filter(rule=>selected.includes(rule.id));
  if (rules.length === 0) return '';
  const intro = language === 'en' ? 'Answer in Markdown and follow these formatting rules:' : '请用 Markdown 回答，并遵循以下格式：';
  return intro + '\n\n' + rules.map((rule,index)=>(index+1)+'. '+rule.text[language]).join('\n');
}

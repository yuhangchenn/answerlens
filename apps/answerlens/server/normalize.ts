import {extractMermaidSource} from '../shared/mermaidSource';

/** Compatibility with the clipboard Markdown normalizer used before AnswerLens. */
export function normalizeMarkdown(text: string): string {
  function mathBody(escape: string, body: string) {
    return (escape.length === 2 ? body.replace(/\\([\\_*`])/g, '$1') : body).trim();
  }
  function plain(value: string) {
    return value.replace(/(?<!\\)(\\{1,2})\(([\s\S]*?)(?<!\\)\1\)/g, (all, escape: string, body: string) => {
      if (!body.trim()) return all;
      return '$' + mathBody(escape, body) + '$';
    });
  }
  function prose(value: string) {
    // Consume display math as a whole so inline delimiters cannot match inside it or across it.
    const protectedSpan = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$|(?<!\\)(\\{1,2})\[([\s\S]*?)(?<!\\)\2\]/g;
    let output = '', at = 0;
    for (const match of value.matchAll(protectedSpan)) {
      const [span, code, escape, body] = match;
      output += plain(value.slice(at, match.index));
      const display = escape && body.trim() ? '$$\n' + mathBody(escape, body) + '\n$$' : span;
      // Markdown can escape literal parentheses. Inside display TeX they are plain characters.
      output += code ? display : display.replace(/(?<!\\)\\([()])/g, '$1');
      at = match.index! + span.length;
    }
    return output + plain(value.slice(at));
  }
  let result = '', pending = '', fence = '';
  for (let line of extractMermaidSource(text.replace(/^\uFEFF/, '')).match(/[^\n]*\n|[^\n]+$/g) || []) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/[\r\n]+$/, ''));
    if (fence) {
      result += line;
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = '';
    } else if (marker) {
      result += prose(pending) + line; pending = ''; fence = marker[1];
    } else {
      line = line.replace(/^( {0,3}#{1,6}\s+)\*\*(.*?)\*\*[ \t]*(\r?\n)?$/, (_, a, b, ending) => a + b + (ending || ''));
      pending += line;
    }
  }
  return result + prose(pending);
}

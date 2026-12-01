/** Compatibility with the clipboard Markdown normalizer used before AnswerLens. */
export function normalizeMarkdown(text: string): string {
  function plain(value: string) {
    for (const [pattern, display] of [[/(?<!\\)(\\{1,2})\[([\s\S]*?)\1\]/g, true],
                                    [/(?<!\\)(\\{1,2})\(([\s\S]*?)\1\)/g, false]] as const) {
      value = value.replace(pattern, (all, escape: string, body: string) => {
        if (!body.trim()) return all;
        if (escape.length === 2) body = body.replace(/\\([\\_*`])/g, '$1');
        return display ? '$$\n' + body.trim() + '\n$$' : '$' + body.trim() + '$';
      });
    }
    return value;
  }
  function prose(value: string) {
    const code = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
    let output = '', at = 0;
    for (const match of value.matchAll(code)) {
      output += plain(value.slice(at, match.index)) + match[0]; at = match.index! + match[0].length;
    }
    return output + plain(value.slice(at));
  }
  let result = '', pending = '', fence = '';
  for (let line of text.replace(/^\uFEFF/, '').match(/[^\n]*\n|[^\n]+$/g) || []) {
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

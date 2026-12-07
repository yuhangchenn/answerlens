const startMarker = /^ {0,3}\[\[ANSWERLENS-MERMAID\]\][ \t]*$/;
const endMarker = /^ {0,3}\[\[\/ANSWERLENS-MERMAID\]\][ \t]*$/;

// ChatGPT's Copy response can append Markdown hard-break backslashes.
const hardBreak = /(?<!\\)\\[ \t]*(?=\r?$)/gm;

// Decode clipboard whitespace only in indentation. Entities in labels are Mermaid source.
const encodedSpace = /&#(?:x0*20|0*32);/gi;
function normalizeIndentation(text: string): string {
  return text.replace(/^(?:[ \t]|&#(?:x0*20|0*32);)+/gim, indentation => indentation.replace(encodedSpace, ' '));
}

/** Convert diagram envelopes and normalize clipboard indentation inside Mermaid fences. */
export function extractMermaidSource(markdown: string): string {
  if (!markdown.includes('[[ANSWERLENS-MERMAID]]') && !markdown.match(encodedSpace)) return markdown;
  const lines = markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const output: string[] = [];
  let fence = '';
  let mermaidFence = false;
  let start = -1;
  let depth = 0;
  let nested = false;
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/\r?\n$/, '');
    const markerLine = line.replace(hardBreak, '');
    if (depth) {
      if (startMarker.test(markerLine)) { depth++; nested = true; }
      if (!endMarker.test(markerLine) || --depth !== 0) continue;
      const body = normalizeIndentation(lines.slice(start + 1, index).join('').replace(hardBreak, ''));
      if (nested || !body.trim()) {
        output.push(lines.slice(start,index + 1).join(''));
      } else {
        const width = [...body.matchAll(/`+/g)].reduce((max, match) => Math.max(max,match[0].length + 1),3);
        const delimiter = '`'.repeat(width);
        const newline = lines[start].endsWith('\r\n') ? '\r\n' : '\n';
        output.push(delimiter + 'mermaid' + newline + body + delimiter + raw.slice(line.length));
      }
      continue;
    }

    const boundary = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (boundary && boundary[1][0] === fence[0] && boundary[1].length >= fence.length && !boundary[2].trim()) {
        fence = '';
        mermaidFence = false;
      } else if (mermaidFence) {
        output.push(normalizeIndentation(raw));
        continue;
      }
    } else if (boundary) {
      fence = boundary[1];
      mermaidFence = /^mermaid(?:\s|$)/i.test(boundary[2].trim());
    } else if (startMarker.test(markerLine)) {
      start = index;
      depth = 1;
      nested = false;
      continue;
    }
    output.push(raw);
  }
  if (depth) output.push(lines.slice(start).join(''));
  return output.join('');
}

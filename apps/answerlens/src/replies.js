import {extractMermaidSource} from '../shared/mermaidSource';

export function replyMarker(documentId, questionId) {
  return `[AL:${encodeURIComponent(documentId)}:${encodeURIComponent(questionId)}]`;
}

export function splitReplies(markdown, documentId, questionIds) {
  const lines = extractMermaidSource(markdown.replace(/^\uFEFF/, '')).replace(/\r\n/g, '\n').split('\n');
  const headings = [];
  let fence;
  for (const [index, line] of lines.entries()) {
    const boundary = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (boundary && boundary[1][0] === fence[0] && boundary[1].length >= fence.length && !boundary[2].trim()) fence = undefined;
      continue;
    }
    if (boundary) { fence = boundary[1]; continue; }
    const heading = /^ {0,3}##\s+(.+)$/.exec(line);
    if (!heading) continue;
    // ChatGPT can bold the entire heading when exporting Markdown.
    const content = heading[1].trim().replace(/^(\*\*|__)(.+)\1$/, '$2');
    const marker = /^\[AL:([^:\]]+):([^\]]+)\]\s*/.exec(content);
    headings.push({index, marker, title: content.slice(marker?.[0].length ?? 0)});
  }
  const counts = new Map();
  const expected = new Map(questionIds.map(id => [replyMarker(documentId, id), id]));
  const candidates = headings.flatMap(({index, marker, title}, i) => {
    if (!marker && !/^(?:问题\s*|Question\s+)\d+\b/i.test(title)) return [];
    const token = marker?.[0].trim();
    if (token) counts.set(token, (counts.get(token) || 0) + 1);
    const body = lines.slice(index + 1, headings[i+1]?.index).join('\n').trim();
    return body ? [{title, body, token}] : [];
  });
  return candidates.map(({title, body, token}) => ({
    title, body, questionId: token && counts.get(token) === 1 ? expected.get(token) || '' : '',
  }));
}

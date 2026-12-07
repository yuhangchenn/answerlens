export function extractNotation(markdown:string):{markdown:string;notation?:string} {
  const lines=markdown.trimEnd().split(/\r?\n/);
  let heading=-1, fence='';
  for(const [i,line] of lines.entries()){
    const mark=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(mark){
      if(!fence) fence=mark[1];
      else if(mark[1][0]===fence[0] && mark[1].length>=fence.length && !mark[2].trim()) fence='';
      continue;
    }
    if(!fence && /^ {0,3}#{1,6}\s+(?:Notation Table|符号表)\s*$/i.test(line))heading=i;
  }
  if(heading<0)return {markdown};
  const table=lines.slice(heading+1).join('\n').trim();
  const rows=table.split('\n').map(line=>line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(cell=>cell.trim()));
  if(rows.length<3 || rows.some(row=>row.length!==2 || row.some(cell=>!cell)) ||
    !/^(symbol|符号)$/i.test(rows[0][0]) || !/^(meaning|含义|释义)$/i.test(rows[0][1]) ||
    !rows[1].every(cell=>/^:?-{3,}:?$/.test(cell)))return {markdown};
  return {markdown:lines.slice(0,heading).join('\n').trimEnd(),notation:table};
}

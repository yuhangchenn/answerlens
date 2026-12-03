
  const selector = "[data-block-id]";
  function eligibleBlocks(article) {
    const seen = new Set();
    return [...article.querySelectorAll(selector)].filter(element => {
      const id = element.dataset.blockId;
      if (!/^block-\d{1,8}$/.test(id || "") || seen.has(id) ||
          element.closest('[hidden], [aria-hidden="true"], .annotation-exclude, .diagram-replaced, [data-print-hide]') ||
          element.matches("hr") || element.querySelector("hr") ||
          element.parentElement?.closest(selector)) return false;
      if (!element.textContent.trim() && !element.querySelector("img,svg,canvas")) return false;
      seen.add(id);
      return true;
    });
  }
  const skip = 'button,script,style,template,.annotation-exclude,[data-print-hide],[hidden],[aria-hidden="true"],.sr-only';
  const annotations = "mark,[data-annotation-id],[data-highlight-id],[class*='annotation-highlight']";
  function indexBlock(block) {
    const segments = [], math = [];
    let text = "";
    function visit(node) {
      if (node.nodeType === 1) {
        if (node.matches(skip)) return;
        if (node.matches('[data-math-tex]')) {
          math.push([text.length,node.dataset.mathTex]);
          segments.push({node,atom:true,start:text.length,end:text.length+1,
                         annotated:!!node.closest(annotations) || !!node.querySelector(annotations)});
          text += '\uFFFC'; return;
        }
        for (const child of node.childNodes) visit(child);
      } else if (node.nodeType === 3 && node.nodeValue.length) {
        const start=text.length; text+=node.nodeValue;
        segments.push({node,atom:false,start,end:text.length,annotated:!!node.parentElement.closest(annotations)});
      }
    }
    const code=block.matches('pre') ? block : block.querySelector('pre code');
    visit(code || block);
    return {block,blockId:block.dataset.blockId,text,segments,textLength:text.length,fingerprint:JSON.stringify([text,math])};
  }
  async function modelsFor(blocks, cryptoAPI=globalThis.crypto) {
    return Promise.all(blocks.map(async block => {
      const model=indexBlock(block);
      model.textHash=[...new Uint8Array(await cryptoAPI.subtle.digest('SHA-256',new TextEncoder().encode(model.fingerprint)))]
        .map(b=>b.toString(16).padStart(2,'0')).join('');
      return model;
    }));
  }
  function blockText(block) {return indexBlock(block).text;}
  function signature(blocks) {return JSON.stringify(blocks.map(b=>[b.dataset.blockId,indexBlock(b).fingerprint]));}
  function applyIntervals(existing,start,end,isRead) {
    if (isRead) {
      const result=[];
      for (const [left,right] of [...existing,[start,end]].sort((a,b)=>a[0]-b[0])) {
        const last=result.at(-1);
        if (last && left<=last[1]) last[1]=Math.max(last[1],right);
        else result.push([left,right]);
      }
      return result;
    }
    return existing.flatMap(([left,right])=> {
      if (right<=start || left>=end) return [[left,right]];
      return [...(left<start ? [[left,start]] : []),...(right>end ? [[end,right]] : [])];
    });
  }
  function comparePoints(document,a,ao,b,bo) {
    const first=document.createRange(),second=document.createRange();
    first.setStart(a,ao);first.collapse(true);second.setStart(b,bo);second.collapse(true);
    return first.compareBoundaryPoints(0,second);
  }
  function selectedChanges(range,models,article) {
    if (!range || range.collapsed || !article.contains(range.startContainer) || !article.contains(range.endContainer)) return [];
    const result=[],doc=article.ownerDocument;
    for (const model of models) {
      let start=Infinity,end=-1;
      for (const segment of model.segments) {
        const unit=doc.createRange();
        if (segment.atom) unit.selectNode(segment.node); else unit.selectNodeContents(segment.node);
        if (comparePoints(doc,range.endContainer,range.endOffset,unit.startContainer,unit.startOffset)<=0 ||
            comparePoints(doc,range.startContainer,range.startOffset,unit.endContainer,unit.endOffset)>=0) continue;
        const left=!segment.atom && range.startContainer===segment.node ? range.startOffset : 0;
        const right=!segment.atom && range.endContainer===segment.node ? range.endOffset : segment.end-segment.start;
        if (left<right) {start=Math.min(start,segment.start+left);end=Math.max(end,segment.start+right);}
      }
      if (start<end) result.push({blockId:model.blockId,textHash:model.textHash,textLength:model.textLength,start,end});
    }
    return result;
  }
  function unreadRanges(model,read) {
    let unread=[[0,model.textLength]];
    for (const [start,end] of read) unread=applyIntervals(unread,start,end,false);
    return intervalRanges(model,unread);
  }
  function intervalRanges(model,intervals,includeAll=false) {
    const ranges=[],doc=model.block.ownerDocument;
    for (const segment of model.segments) {
      if (!includeAll && (segment.annotated || segment.atom)) continue;
      // Display equations get one background on the outer box.
      if (segment.atom && segment.node.dataset.mathDisplay === 'true') continue;
      for (const [start,end] of intervals) {
        const left=Math.max(start,segment.start),right=Math.min(end,segment.end);
        if (left>=right) continue;
        const range=doc.createRange();
        if(segment.atom){range.selectNode(segment.node);ranges.push(range);continue;}
        range.setStart(segment.node,left-segment.start);
        range.setEnd(segment.node,right-segment.start);
        ranges.push(range);
      }
    }
    return ranges;
  }

export {eligibleBlocks,blockText,signature,indexBlock,modelsFor,applyIntervals,selectedChanges,unreadRanges,intervalRanges};

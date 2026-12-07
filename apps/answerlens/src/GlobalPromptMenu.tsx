import {useRef,useState} from 'react';
import {formattingPrompt,formattingRules} from './formattingPrompt';

export function GlobalPromptMenu({english}:{english:boolean}) {
  const language=english?'en':'zh';
  const [selected,setSelected]=useState<string[]>(()=>formattingRules.map(rule=>rule.id));
  const [result,setResult]=useState<'copied'|'failed'>();
  const preview=useRef<HTMLTextAreaElement>(null);
  const menu=useRef<HTMLDetailsElement>(null);
  const trigger=useRef<HTMLElement>(null);
  const prompt=formattingPrompt(language,selected);
  const title=english?'GPT instructions':'GPT 自定义指令';

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setResult('copied');
    } catch {
      setResult('failed');
      preview.current?.focus();
      preview.current?.select();
    }
  }

  return <details className="global-prompt-menu" name="reader-header-menu" ref={menu}
    onKeyDown={event=>{
      if (event.key!=='Escape' || !menu.current?.open) return;
      event.stopPropagation();
      event.preventDefault();
      menu.current.open=false;
      trigger.current?.focus();
    }}>
    <summary ref={trigger} aria-label={title} title={title}>GPT<span>{english?' instructions':' 自定义指令'}</span></summary>
    <div className="settings-panel global-prompt-panel">
      <p className="settings-help">{english
        ? 'Choose the rules you want, then paste them into ChatGPT settings under Personalization → Custom instructions.'
        : '选择需要的规则，然后粘贴到 ChatGPT 的「设置 → 个性化 → 自定义指令」。'}</p>
      <fieldset aria-label={english?'Formatting rules':'格式规则'}>
        {formattingRules.map(rule=><label key={rule.id}>
          <input type="checkbox" checked={selected.includes(rule.id)} onChange={event=>{
            const checked=event.currentTarget.checked;
            setSelected(old=>checked?[...old,rule.id]:old.filter(id=>id!==rule.id));
            setResult(undefined);
          }}/>{rule.label[language]}
        </label>)}
      </fieldset>
      <textarea ref={preview} readOnly rows={6} aria-label={english?'Instruction preview':'指令预览'} value={prompt}/>
      <div className="line">
        <button type="button" className="primary" disabled={!prompt} onClick={()=>void copy()}>
          {english?'Copy selected instructions':'复制所选指令'}
        </button>
        {result && <span role="status">{result==='copied' ? (english?'Copied':'已复制') :
          (english?'Copy the selected text manually.':'请手动复制已选中的文字。')}</span>}
      </div>
    </div>
  </details>;
}

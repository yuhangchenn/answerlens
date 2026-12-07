import React,{useRef,useState} from 'react';

export function PdfExport({id,title,english}:{id:string;title:string;english:boolean}) {
  const busy=useRef(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  async function download() {
    if (busy.current) return;
    busy.current=true;
    setPending(true);
    setError('');
    try {
      const key=document.querySelector<HTMLMetaElement>('meta[name="answerlens-token"]')?.content ?? '';
      const response=await fetch('/api/reader/documents/'+encodeURIComponent(id)+'/pdf',{
        method:'POST',headers:{'X-AnswerLens-Key':key},
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;
      link.download=title.replace(/[\\/:*?"<>|]/g,'_')+'.pdf';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    } catch {
      setError(english?'PDF export failed. Check that Chrome is installed and retry.':'PDF 导出失败，请确认已安装 Chrome 后重试。');
    } finally {
      busy.current=false;
      setPending(false);
    }
  }
  return <div className="pdf-export-control">
    <button type="button" disabled={pending} onClick={()=>void download()}>
      {pending ? (english?'Exporting…':'正在导出…') : (english?'Export PDF':'导出 PDF')}
    </button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

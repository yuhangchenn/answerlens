export async function api(path: string, data?: unknown, signal?: AbortSignal) {
  const key=document.querySelector<HTMLMetaElement>('meta[name="answerlens-token"]')?.content || '';
  const response=await fetch('/api/reader'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-AnswerLens-Key':key},
    ...(data===undefined?{}:{body:JSON.stringify(data)}),cache:'no-store',signal});
  const value=await response.json();if(!response.ok)throw new Error(value.error || '读取或保存失败');return value;
}

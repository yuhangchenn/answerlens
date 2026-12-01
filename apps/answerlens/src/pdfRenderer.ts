/// <reference types="vite/client" />
import {getDocument, GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';

const assets = import.meta.glob<string>(
  ['../node_modules/pdfjs-dist/cmaps/*.bcmap','../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}'],
  {eager:true,query:'?url&inline',import:'default'},
);
const files = new Map(Object.entries(assets).map(([path,url])=>[path.split('/').at(-1),url]));

class BundledPdfData {
  async fetch({filename}: {filename:string}) {
    const url = files.get(filename);
    if (!url) throw new Error('PDF font resource is unavailable');
    return new Uint8Array(await (await fetch(url)).arrayBuffer());
  }
}

export async function loadPdf(blob:Blob) {
  GlobalWorkerOptions.workerSrc ||= URL.createObjectURL(new Blob([worker],{type:'text/javascript'}));
  const task = getDocument({
    data:new Uint8Array(await blob.arrayBuffer()), BinaryDataFactory:BundledPdfData,
    useWorkerFetch:false, useWasm:false,
  });
  try {
    const pdf = await task.promise;
    await pdf.getPage(1);
    return {pdf,destroy:()=>task.destroy()};
  } catch(error) {
    await task.destroy();
    throw error;
  }
}

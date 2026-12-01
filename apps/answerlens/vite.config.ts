import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {viteSingleFile} from 'vite-plugin-singlefile';
import path from 'node:path';
import {katexWoff2Only} from '../../build/katex-woff2-only';
export default defineConfig({plugins:[react(),tailwindcss(),katexWoff2Only(),viteSingleFile()],resolve:{dedupe:['react','react-dom'],alias:{
  '@plannotator/ui':path.resolve(__dirname,'../../packages/ui'),
  'shiki/wasm':path.resolve(__dirname,'../../build/shiki-wasm-stub.ts'),
  '@pierre/highlights/themes/loader':path.resolve(__dirname,'../../build/pierre-highlights-stub.ts'),
  '@pierre/highlights':path.resolve(__dirname,'../../build/pierre-highlights-stub.ts'),
  '@pierre/patches':path.resolve(__dirname,'../../build/pierre-patches-stub.ts'),
}},build:{target:'esnext',cssCodeSplit:false,assetsInlineLimit:100_000_000,chunkSizeWarningLimit:100000,rollupOptions:{output:{inlineDynamicImports:true}}}});

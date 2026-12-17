import { defineConfig } from 'vite';

const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers', 'kokoro-js', '@mlc-ai/web-llm'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  // Cross-origin isolation unlocks SharedArrayBuffer, so the on-device voice and
  // hearing models can use multithreaded WebAssembly.
  server: { host: true, headers: isolation },
  preview: { headers: isolation },
});

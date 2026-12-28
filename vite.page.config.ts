import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  publicDir: false,
  build: {
    outDir: mode === 'live' ? 'dist-live/assets' : 'dist/assets',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/page-world/index.ts'),
      formats: ['iife'],
      name: 'AttentionXPageObserver',
      fileName: () => 'page-observer.js',
    },
  },
}))

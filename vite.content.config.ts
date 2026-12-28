import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => ({
  publicDir: false,
  build: {
    outDir: mode === 'live' ? 'dist-live/assets' : 'dist/assets',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content/index.ts'),
      formats: ['iife'],
      name: 'AttentionXContent',
      fileName: () => 'content.js',
    },
  },
}))

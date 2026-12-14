import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig({
  plugins: [react()],
  publicDir: resolve(root, 'client/public'),
  build: { outDir: resolve(root, 'dist/client'), emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:4000' } }
})

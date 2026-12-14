import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = dirname(fileURLToPath(import.meta.url))
export default defineConfig({ plugins:[react()], root:resolve(root,'client'), build:{outDir:resolve(root,'dist/client'),emptyOutDir:true}, server:{proxy:{'/api':'http://localhost:4000'}} })
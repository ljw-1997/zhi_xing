import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // GitHub Pages is kept as a fallback during the hosting migration.
  // Cloudflare Pages uses the default root path.
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Cloudflare Pages and the Tauri WebView serve the SPA from the root path.
  base: '/',
  plugins: [react()],
})

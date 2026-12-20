import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/zhi_xing/',
  plugins: [react()],
  build: {
    manifest: true,
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The app's version in error reports: the commit Vercel builds, else 'dev'.
const APP_VERSION = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'dev'

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  base: process.env.VITE_BASE_URL || '/',
  build: {
    rollupOptions: {
      output: {
        // The Trainer's generated spots are a big block of data that rarely
        // changes: a chunk of their own stays cached across app updates.
        manualChunks: id => (id.includes('situationsGenerated.data') ? 'trainer-spots' : undefined),
      },
    },
  },
})

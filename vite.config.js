import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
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

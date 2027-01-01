import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 4179,
    strictPort: true,
    watch: {
      usePolling: true,
      interval: 300,
      ignored: ['**/src-tauri/**', '**/.superpowers/**'],
    },
  },
  build: {
    outDir: 'dist-personal',
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        personal: 'personal.html',
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-lucide';
          }
          if (id.includes('node_modules/canvas-confetti/')) {
            return 'vendor-confetti';
          }
          if (id.includes('src/components/Canvas/pdfExport.ts') || id.includes('node_modules/pdf-lib/')) {
            return 'pdf-export';
          }
          if (id.includes('src/components/Canvas/') || id.includes('pdfjs-dist')) {
            return 'canvas-engine';
          }
        },
      },
    },
  },
});

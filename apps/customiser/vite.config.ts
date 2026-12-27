import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/_admin/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
  },
  server: {
    port: 5174,
    proxy: {
      '/_admin/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
      '/_admin/preview': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
      '/auth': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
    },
  },
});

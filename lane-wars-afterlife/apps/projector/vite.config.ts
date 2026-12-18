import { defineConfig } from 'vite';

export default defineConfig({
  base: '/projector/',
  server: {
    proxy: {
      '/projector': { target: 'ws://localhost:3000', ws: true },
      '/api': { target: 'http://localhost:3000' },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});

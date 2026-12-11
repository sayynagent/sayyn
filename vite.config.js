import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three-wave';
          if (id.includes('node_modules/gsap')) return 'gsap-motion';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3842',
      '/proof': 'http://127.0.0.1:3842',
      '/proof.json': 'http://127.0.0.1:3842',
      '/docs': 'http://127.0.0.1:3842',
      '/mcp': 'http://127.0.0.1:3842',
      '/admin': 'http://127.0.0.1:3842',
    },
  },
});

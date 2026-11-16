import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs separately; proxy /api and /uploads to it so the
// browser sees a single origin (needed for the httpOnly auth cookie).
const apiTarget = process.env.VITE_API_PROXY || 'http://localhost:4010';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 6060,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/uploads': { target: apiTarget, changeOrigin: false },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});

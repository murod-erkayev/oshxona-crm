import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev rejimida /api va /uploads backend'ga (3000-port) yo'naltiriladi
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000',
    },
  },
});

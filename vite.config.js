import { defineConfig } from 'vite';
export default defineConfig({ server: { host: 'localhost' }, build: { target: 'es2022', chunkSizeWarningLimit: 4000 } });

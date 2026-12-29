import path from 'node:path'; import { defineConfig } from 'vite';
// The page around the Godot build. The engine's own files and the maps are put beside it by tools/godot/build.mjs
export default defineConfig({ root: import.meta.dirname, base: './', publicDir: false, build: { target: 'es2022', outDir: process.env.WEB_OUT ?? path.resolve(import.meta.dirname, '../../../godot/build/web'), emptyOutDir: false } });

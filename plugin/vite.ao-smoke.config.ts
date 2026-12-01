import { defineConfig } from 'vite'

/** Standalone headless smoke build; not part of the deployed plugin. */
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: process.env.AO_SMOKE_OUT ?? 'dist-ao-smoke',
    emptyOutDir: true,
    rollupOptions: {
      input: ['smoke/ao-smoke.html'],
    },
  },
})

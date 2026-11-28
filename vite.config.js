import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run dev`   -> dev server on http://localhost:5173
// `npm run build` -> ONE self-contained dist/index.html (opens by double-click, or host anywhere)
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { chunkSizeWarningLimit: 2000 },
});

// Builds the Designer connector (server/mcp/main.ts) into one Node file: dist-mcp/main.js.
// Everything is bundled except the two native packages (onnxruntime-node, sharp), which the server installs in
// /opt/designer/node_modules; it also needs the public/ folder (fonts, resvg.wasm) and models/modnet.onnx.
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  resolve: { alias: [{ find: /^opentype\.js$/, replacement: new URL('./server/mcp/opentype-shim.ts', import.meta.url).pathname }] },
  build: {
    ssr: 'server/mcp/main.ts',
    outDir: 'dist-mcp',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { format: 'es', entryFileNames: 'main.js' } },
  },
  ssr: { noExternal: true, external: ['onnxruntime-node', 'sharp'], target: 'node' },
});

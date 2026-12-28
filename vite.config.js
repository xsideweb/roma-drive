import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5178, watch: { ignored: ['**/references/**', '**/.cache/**', '**/shots/**'] } },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000, rollupOptions: { input: ['index.html', 'salon.html'] } },
  worker: { format: 'es' },
  optimizeDeps: { esbuildOptions: { target: 'esnext' }, exclude: ['three-mesh-bvh'], entries: ['index.html', 'salon.html'], include: ['three', 'three/webgpu', 'three/tsl', 'oidn-webgpu', 'three-gpu-pathtracer/webgpu'] },
});

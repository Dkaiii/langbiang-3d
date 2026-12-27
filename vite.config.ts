import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2022',
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return
          if (id.includes('/three/build/three.core')) return 'three-core'
          if (id.includes('/three/')) return 'three-renderer'
          if (id.includes('/postprocessing/')) return 'effects'
          if (id.includes('/@react-three/fiber/')) return 'fiber'
          if (/\/(react|react-dom|scheduler)\//.test(id)) return 'react'
        },
      },
    },
  },
})

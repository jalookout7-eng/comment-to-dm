/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['api/**/*.test.ts'],
    unstubEnvs: true,
    unstubGlobals: true,
  },
})

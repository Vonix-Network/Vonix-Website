import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const root = new URL('.', import.meta.url).pathname
  const env = loadEnv(mode, root, '')
  const API_ORIGIN = env.VITE_API_ORIGIN || `http://192.168.0.45:${env.VITE_API_PORT || 5175}`

  return {
    plugins: [react()],
    server: {
      host: true, // Allow external access
      allowedHosts: ['vonix.network', 'api.vonix.network'], // Whitelist specific domains
      proxy: {
        '/api': {
          target: API_ORIGIN,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  }
})
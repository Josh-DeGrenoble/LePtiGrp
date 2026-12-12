import { defineConfig } from 'vitest/config'

// Tests unitaires de la logique pure (comptes, calendrier, chiffrement, hors ligne) : `npm test`
export default defineConfig({
  define: { __BUILD__: JSON.stringify({ sha: 'test', pr: null, message: '', branch: 'test', env: 'test', at: new Date(0).toISOString() }) },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
})

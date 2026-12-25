import { defineConfig } from '@playwright/test'
import { TOKEN } from './e2e/mock/index.js'

const PORT = 4173

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  // The map is rendered in software here, so leave a core for the browser's GPU process
  workers: process.env.CI ? 2 : 3,
  fullyParallel: true,
  use: {
    baseURL: `http://localhost:${PORT}/MapsApp/`,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    locale: 'de-DE',
    trace: 'retain-on-failure',
  },
  webServer: {
    // Tests run against the real production build
    command: `npx vite build --outDir node_modules/.e2e-dist && npx vite preview --outDir node_modules/.e2e-dist --port ${PORT} --strictPort`,
    port: PORT,
    env: { VITE_MAPBOX_TOKEN: TOKEN },
    reuseExistingServer: false,
    timeout: 60_000,
  },
})

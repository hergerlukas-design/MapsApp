import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Emits sw.js with the list of files that make up this build. */
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const wanted = (file) => /\.(js|css)$/.test(file) || /-latin-\d.*\.woff2$/.test(file)
    const files = ['./', ...readdirSync('public'), ...Object.keys(bundle).filter(wanted)]
    const source = readFileSync('src/sw.js', 'utf8')
    // public/ files and index.html have no hash in their name, so their content has to count as well
    const hash = createHash('sha256').update(files.join()).update(source).update(readFileSync('index.html'))
    readdirSync('public').forEach((f) => hash.update(readFileSync(`public/${f}`)))
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: source.replace('__VERSION__', hash.digest('hex').slice(0, 10)).replace('self.__FILES__', JSON.stringify(files)),
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorker()],
  base: '/MapsApp/',
  build: {
    // mapbox-gl alone is ~2 MB; it is loaded separately, after the instruments are on screen
    chunkSizeWarningLimit: 2100,
  },
  test: { include: ['src/**/*.test.js'] },
})

import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { buildSale, buyPage, priceInPages } from './sale-build.ts'

/**
 * The buy page is built apart from the other pages. The legacy plugin would add scripts that its
 * content policy refuses, and no browser that needs them can run BOSS for web. On its own this
 * build is a complete page, which is how the sandbox one is served.
 */
export default defineConfig(({ mode }) => {
  const build = buildSale(mode)
  const { environment, sale } = build
  return {
    plugins: [priceInPages(build), buyPage(build)],
    define: {
      __APP_ADDRESS__: JSON.stringify(sale.app),
      __PADDLE_ENVIRONMENT__: JSON.stringify(environment),
      __PADDLE_SALE__: JSON.stringify(sale.live),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      rollupOptions: { input: resolve(import.meta.dirname, 'buy.html') },
      sourcemap: false,
    },
  }
})

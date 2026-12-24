import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HtmlTagDescriptor, Plugin } from 'vite'
import { parseWebSale, type PaddleEnvironment, type WebSale } from './src/sale.ts'

export type BuildSale = { environment: PaddleEnvironment; sale: WebSale }

/**
 * Every build sells what `web-sale.json` says. Only `--mode sandbox`, which is never published,
 * takes the same settings from BOSS_SANDBOX_SALE instead, with a sandbox token.
 */
export function buildSale(mode: string): BuildSale {
  if (mode !== 'sandbox')
    return {
      environment: 'production',
      sale: parseWebSale(readFileSync(resolve(import.meta.dirname, 'web-sale.json'), 'utf8')),
    }
  const settings = process.env['BOSS_SANDBOX_SALE']
  if (!settings) throw new Error('A sandbox build needs BOSS_SANDBOX_SALE')
  return { environment: 'sandbox', sale: parseWebSale(settings, 'sandbox') }
}

/** Writes the price into the pages that show it. */
export function priceInPages({ sale }: BuildSale): Plugin {
  return {
    name: 'boss-price-in-pages',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%PRICE%', sale.price) },
  }
}

const PADDLE_HOSTS: Record<PaddleEnvironment, { frame: string; styles: string }> = {
  production: { frame: 'https://buy.paddle.com', styles: 'https://cdn.paddle.com' },
  sandbox: { frame: 'https://sandbox-buy.paddle.com', styles: 'https://sandbox-cdn.paddle.com' },
}

/**
 * The buy page may load the site's own files and fonts, and Paddle's form when BOSS is on sale.
 * Paddle's script places its form with inline styles. Its analytics are not allowed.
 */
function contentPolicy({ environment, sale }: BuildSale): string {
  const paddle = PADDLE_HOSTS[environment]
  const whenOnSale = (source: string) => (sale.live ? ` ${source}` : '')
  return [
    "default-src 'none'",
    `script-src 'self'${whenOnSale('https://cdn.paddle.com')}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com${whenOnSale(paddle.styles)}`,
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    `frame-src ${sale.live ? paddle.frame : "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

/** Keeps the half of the buy page that is true, and gives the page its content policy. */
export function buyPage(build: BuildSale): Plugin {
  const absent = build.sale.live ? 'not-on-sale' : 'on-sale'
  const absentPart = new RegExp(`<!-- ${absent} -->[\\s\\S]*?<!-- /${absent} -->`, 'g')
  const policy: HtmlTagDescriptor = {
    tag: 'meta',
    attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy(build) },
    injectTo: 'head-prepend',
  }
  return {
    name: 'boss-buy-page',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, { server }) => ({
        html: html.replaceAll(absentPart, '').replaceAll('%APP%', build.sale.app),
        // Vite's development server adds inline scripts and a socket that the policy refuses.
        tags: server ? [] : [policy],
      }),
    },
  }
}

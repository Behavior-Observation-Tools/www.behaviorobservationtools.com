/**
 * What the website says about BOSS for web, and sells. `web-sale.json` holds it. The site is built
 * from it, and the monorepo's release commands refuse to publish one that disagrees with BOSS.
 */

/** What Paddle needs to open its form. Both are public by Paddle's design. */
export type PaddleSale = { paddlePriceId: string; paddleClientToken: string }

/** Where the website publishes the buy page. BOSS's Buy opens it. */
export const BUY_PAGE = 'https://www.behaviorobservationtools.com/buy.html'

export type WebSale = {
  /** USD before tax, as `$59.99`. */
  price: string
  /** Where a buyer returns to BOSS. */
  app: string
  /** Null until BOSS for web is on sale. */
  live: PaddleSale | null
}

export type PaddleEnvironment = 'production' | 'sandbox'

const PRICE = /^\$(?:0|[1-9]\d{0,8})\.\d{2}$/
const PRICE_ID = /^pri_[a-z0-9]{26}$/
const CLIENT_TOKEN: Record<PaddleEnvironment, RegExp> = {
  production: /^live_[A-Za-z0-9]{27}$/,
  sandbox: /^test_[A-Za-z0-9]{27}$/,
}

/** The fields of an object that has exactly these names. */
function fieldsOf(value: unknown, names: string[], where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${where} must be an object`)
  const given = Object.keys(value).toSorted().join(', ')
  const expected = names.toSorted().join(', ')
  if (given !== expected) throw new Error(`${where} must hold exactly: ${expected}`)
  return value as Record<string, unknown>
}

function matching(value: unknown, pattern: RegExp, name: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`${name} is not valid`)
  return value
}

/** An https address with no query or fragment, so that nothing can be added to a sale through it. */
function plainAddress(value: unknown, name: string): string {
  if (typeof value === 'string' && URL.canParse(value)) {
    const { protocol, origin, pathname } = new URL(value)
    if (protocol === 'https:' && origin + pathname === value) return value
  }
  throw new Error(`${name} must be an https address with no query or fragment`)
}

/** Reads a sale, whose token must belong to `environment`. A refusal names the setting. */
export function parseWebSale(text: string, environment: PaddleEnvironment = 'production'): WebSale {
  const sale = fieldsOf(JSON.parse(text), ['price', 'app', 'live'], 'the web sale')
  const parsed = {
    price: matching(sale['price'], PRICE, 'price'),
    app: plainAddress(sale['app'], 'app'),
  }
  if (sale['live'] === null) return { ...parsed, live: null }
  const live = fieldsOf(sale['live'], ['paddlePriceId', 'paddleClientToken'], 'live')
  return {
    ...parsed,
    live: {
      paddlePriceId: matching(live['paddlePriceId'], PRICE_ID, 'paddlePriceId'),
      paddleClientToken: matching(
        live['paddleClientToken'],
        CLIENT_TOKEN[environment],
        'paddleClientToken',
      ),
    },
  }
}

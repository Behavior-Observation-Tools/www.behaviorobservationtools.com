import type { PaddleEnvironment, PaddleSale } from '../sale'
import { initializeTheme } from './theme'

/** Fixed when the site is built. Nothing a visitor or an address supplies changes the sale. */
declare const __APP_ADDRESS__: string
declare const __PADDLE_ENVIRONMENT__: PaddleEnvironment
/** Null while BOSS is not on sale, which leaves the code below out of the page. */
declare const __PADDLE_SALE__: PaddleSale | null

/** The parts of Paddle.js this page uses: https://developer.paddle.com/paddle-js.md */
type PaddleEvent = {
  name?: string
  data?: { status?: string; customer?: { email?: string | null } }
}
type PaddleJs = {
  Environment: { set(environment: 'sandbox'): void }
  Initialize(options: { token: string; eventCallback(event: PaddleEvent): void }): void
  Checkout: {
    open(options: {
      items: { priceId: string; quantity: number }[]
      settings: { theme: 'light' | 'dark'; showAddDiscounts: boolean }
    }): void
    close(): void
  }
}
declare global {
  interface Window {
    Paddle?: PaddleJs
  }
}

const PADDLE_SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js'
const FORM_SILENCE_MS_MAX = 30_000
/**
 * Events that only a form on the screen sends: it has loaded, or someone is using it. Until one comes
 * the buyer may be looking at nothing, whatever else Paddle reports.
 */
const FROM_SHOWN_FORM = /^checkout\.(?:loaded$|customer\.|payment\.)/
/** Paddle's names for a form whose order has no payment. */
const UNPAID = new Set(['draft', 'ready'])
/** Paddle's names for a form whose order is paid, which a buyer can close before Paddle says so. */
const PAID = new Set(['paid', 'completed'])

const CLOSED = 'Payment form closed.'
const NOT_OPENED = 'The payment form did not open.'
/** Speaks for one form only: another tab may hold a payment this page knows nothing about. */
const NOT_CHARGED = 'This attempt was not charged.'
const NOT_CONFIRMED =
  'Paddle has not confirmed your payment. Check your email for a receipt before you pay again.'
const MAYBE_CHARGED =
  'If you entered card details, check your email for a receipt before you try again.'
const LATER = 'Try again later.'
const BLOCKED = 'A school or work filter may be blocking paddle.com. Try another network.'

/**
 * Set from the moment a buyer submits a payment until an order. Paddle's `checkout.payment.failed`
 * does not end it: Paddle sends the same event when a bank declines and when its answer to a payment
 * it took is lost on the way. The tab keeps it, so neither a reload nor another try makes the page
 * forget a payment that may have gone through.
 * Where that fails, the page's own advice to look for a receipt before paying still stands.
 */
const UNCONFIRMED_KEY = 'boss-unconfirmed-payment'
function wasUnconfirmed(): boolean {
  try {
    return sessionStorage.getItem(UNCONFIRMED_KEY) !== null
  } catch {
    // The browser refuses storage to this site.
    return false
  }
}
function keepUnconfirmed(value: boolean): void {
  try {
    if (value) sessionStorage.setItem(UNCONFIRMED_KEY, 'true')
    else sessionStorage.removeItem(UNCONFIRMED_KEY)
  } catch (error) {
    console.warn('The browser does not store anything for this site', error)
  }
}

const theme = initializeTheme()
if (__PADDLE_SALE__) sell(__PADDLE_SALE__)

function part(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`The buy page has no #${id}`)
  return element
}

/**
 * Paddle.js also takes its orders from the page's address: it can be told to open another
 * transaction or to use another environment. An empty address tells it nothing.
 */
function clearAddress(): void {
  history.replaceState(null, '', location.pathname)
}

async function loadPaddle(): Promise<PaddleJs> {
  if (window.Paddle) return window.Paddle
  const script = document.createElement('script')
  script.src = PADDLE_SCRIPT
  await new Promise<void>((resolve, reject) => {
    script.addEventListener('load', () => resolve())
    script.addEventListener('error', () => reject(new Error('Paddle.js did not load')))
    document.head.append(script)
  }).finally(() => script.remove())
  if (!window.Paddle) throw new Error('Paddle.js did not start')
  return window.Paddle
}

function sell({ paddlePriceId, paddleClientToken }: PaddleSale): void {
  const pay = part('pay')
  const status = part('payment-status')
  const back = part('back')
  const payLabel = pay.textContent
  let unconfirmed = wasUnconfirmed()
  type Form = {
    /** Paddle.js has been asked for the form. Until then nothing can have been paid. */
    asked: boolean
    shown: boolean
    silence: number
  }
  /** The form being opened or shown. */
  let form: Form | null = null
  let initialized = false

  part('needs-script').remove()
  if (unconfirmed) status.textContent = NOT_CONFIRMED
  pay.hidden = false
  pay.addEventListener('click', () => void open())

  function setUnconfirmed(value: boolean): void {
    unconfirmed = value
    keepUnconfirmed(value)
  }

  function setOpening(value: boolean): void {
    pay.setAttribute('aria-disabled', String(value))
    pay.textContent = value ? 'Opening payment form…' : payLabel
  }

  /** The form is gone and nothing was bought as far as Paddle has said. */
  function offerAgain(...sentences: string[]): void {
    if (form) clearTimeout(form.silence)
    form = null
    setOpening(false)
    status.textContent = sentences.join(' ')
    pay.focus()
  }

  function ordered(email: string): void {
    setUnconfirmed(false)
    if (form) clearTimeout(form.silence)
    form = null
    // A fragment stays in the browser, so no server or log on the way holds the email.
    const address = `${__APP_ADDRESS__}#customer_email=${encodeURIComponent(email)}`
    pay.remove()
    status.textContent = 'Order placed. Opening BOSS…'
    back.textContent = 'Open BOSS'
    back.setAttribute('href', address)
    back.focus()
    // Back from BOSS then skips this page.
    location.replace(address)
  }

  function received({ name, data }: PaddleEvent): void {
    if (name === 'checkout.completed') {
      ordered(data?.customer?.email ?? '')
      return
    }
    if (!form) return
    if (name && FROM_SHOWN_FORM.test(name)) {
      form.shown = true
      clearTimeout(form.silence)
      setOpening(false)
    }
    switch (name) {
      case 'checkout.payment.initiated':
        setUnconfirmed(true)
        break
      case 'checkout.closed':
        if (PAID.has(data?.status ?? '')) {
          ordered(data?.customer?.email ?? '')
          break
        }
        if (!UNPAID.has(data?.status ?? '')) setUnconfirmed(true)
        if (unconfirmed) offerAgain(NOT_CONFIRMED)
        else offerAgain(CLOSED, NOT_CHARGED)
        break
      case 'checkout.error':
        // Once the form is shown it explains its own errors.
        if (!form.shown) {
          offerAgain(NOT_OPENED, unconfirmed ? NOT_CONFIRMED : NOT_CHARGED, LATER)
          window.Paddle?.Checkout.close()
        }
        break
    }
  }

  /** Nothing has come from Paddle in time. A filter may hold a request open without refusing it. */
  function gaveUp({ asked }: Form): void {
    const charge = asked ? MAYBE_CHARGED : NOT_CHARGED
    offerAgain(NOT_OPENED, unconfirmed ? NOT_CONFIRMED : charge, BLOCKED)
    if (asked) window.Paddle?.Checkout.close()
  }

  async function open(): Promise<void> {
    if (form) return
    setOpening(true)
    status.textContent = unconfirmed ? NOT_CONFIRMED : ''
    const opened: Form = {
      asked: false,
      shown: false,
      silence: window.setTimeout(() => gaveUp(opened), FORM_SILENCE_MS_MAX),
    }
    form = opened
    try {
      const paddleJs = await loadPaddle()
      // The script came after this attempt was given up. The next press uses it.
      if (form !== opened) return
      clearAddress()
      if (!initialized) {
        if (__PADDLE_ENVIRONMENT__ === 'sandbox') paddleJs.Environment.set('sandbox')
        paddleJs.Initialize({ token: paddleClientToken, eventCallback: received })
        initialized = true
      }
      opened.asked = true
      paddleJs.Checkout.open({
        items: [{ priceId: paddlePriceId, quantity: 1 }],
        settings: { theme: theme.getResolvedTheme(), showAddDiscounts: false },
      })
    } catch (error) {
      console.error(error)
      if (form === opened)
        offerAgain(NOT_OPENED, unconfirmed ? NOT_CONFIRMED : NOT_CHARGED, BLOCKED)
    }
  }
}

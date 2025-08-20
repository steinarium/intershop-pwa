const fs = require('fs');
const path = require('path');

const BASE_ORIGIN = process.env.LHCI_BASE_ORIGIN || 'http://localhost:4200';
const LOGIN_PATH = '/login';
const LOGIN_URL = `${BASE_ORIGIN}${LOGIN_PATH}`;

const PROTECTED_PATHS = ['/account', '/account/orders', '/account/addresses', '/login'];
const DEBUG = process.env.LHCI_LOGIN_DEBUG === '1';
const MAX_RETRIES = 3;
const COOKIE_FILE = '.lighthouseci/auth-cookies.json';

let loginInProgress = false;
let loginDone = false;
let cookiesLoaded = false;

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function ensureDir(p) {
  try {
    fs.mkdirSync(p, { recursive: true });
  } catch {}
}

function tryLoadCookies() {
  if (cookiesLoaded || loginDone) return;
  try {
    if (fs.existsSync(COOKIE_FILE)) {
      const raw = fs.readFileSync(COOKIE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) {
        cookiesLoaded = true;
        loginDone = true; // optimistic – will be validated lazily
        if (DEBUG) console.log('[LHCI-AUTH] Loaded cookies from file');
      }
    }
  } catch (e) {
    if (DEBUG) console.log('[LHCI-AUTH] Failed to load cookies:', e.message);
  }
}

async function applyLoadedCookies(browser) {
  if (!cookiesLoaded) return;
  try {
    const context = (await browser.pages())[0] || (await browser.newPage());
    // Need a domain context; navigate quickly to base origin root (avoid login redirect chains)
    await context.goto(BASE_ORIGIN, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
    const raw = fs.readFileSync(COOKIE_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    await context.browserContext().addCookies(parsed);
    if (DEBUG) console.log('[LHCI-AUTH] Applied stored cookies');
  } catch (e) {
    if (DEBUG) console.log('[LHCI-AUTH] Could not apply cookies:', e.message);
  }
}

async function dumpDebug(page, stage) {
  try {
    const dir = '.lighthouseci/debug';
    ensureDir(dir);
    const html = await page.content();
    fs.writeFileSync(path.join(dir, `login-${Date.now()}-${stage}.html`), html.slice(0, 40000));
    await page
      .screenshot({ path: path.join(dir, `login-${Date.now()}-${stage}.png`), fullPage: false })
      .catch(() => {});
    console.log('[LHCI-AUTH] Debug dump created');
  } catch (e) {
    console.log('[LHCI-AUTH] Debug dump failed:', e.message);
  }
}

async function waitAngularStable(page, timeout = 10000) {
  try {
    await page.waitForFunction(
      () =>
        (window.getAllAngularTestabilities && window.getAllAngularTestabilities().every(t => t.isStable())) ||
        document.querySelector('form input'),
      { timeout }
    );
  } catch {
    /* ignore */
  }
}

async function first(page, selectors, timeoutPer = 3000) {
  for (const sel of selectors) {
    try {
      await page.waitForSelector(sel, { timeout: timeoutPer });
      return sel;
    } catch {}
  }
  return undefined;
}

async function findInputByHeuristics(page, typeHints) {
  const handles = await page.$$('input');
  for (const h of handles) {
    const props = await page.evaluate(el => {
      return {
        name: el.getAttribute('name'),
        id: el.id,
        type: el.getAttribute('type'),
        placeholder: el.getAttribute('placeholder'),
        formControlName: el.getAttribute('formcontrolname'),
      };
    }, h);
    const hay = Object.values(props).join(' ').toLowerCase();
    if (typeHints.some(hh => hay.includes(hh))) {
      if (props.name) return `input[name="${props.name}"]`;
      if (props.id) return `#${props.id}`;
      return 'input';
    }
  }
  return undefined;
}

async function isLoggedIn(page) {
  try {
    // quick DOM check
    if (await page.$('[data-testing-id="user-info"]')) return true;
    const cookies = await page.cookies();
    return cookies.some(c => /auth|session/i.test(c.name));
  } catch {
    return false;
  }
}

async function attemptLogin(browser, email, password, attempt) {
  const page = await browser.newPage();
  const tag = `[LHCI-AUTH][try ${attempt}]`;
  try {
    if (DEBUG) console.log(tag, 'open login');
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitAngularStable(page, 8000);

    const cookieButton = await first(page, [
      'button[aria-label*="accept" i]',
      'button[aria-label*="zustimmen" i]',
      'button.cookie-accept',
      'button#acceptAll',
    ]);
    if (cookieButton) {
      await page.click(cookieButton).catch(() => {});
      await wait(200);
    }

    const userSelector =
      (await first(page, ['input[name="login" i]', 'input[formcontrolname="login" i]', '#login'])) ||
      (await first(page, ['input[type="email" i]'])) ||
      (await findInputByHeuristics(page, ['login', 'user', 'email']));
    const passSelector =
      (await first(page, ['input[name="password" i]', 'input[formcontrolname="password" i]', '#password'])) ||
      (await first(page, ['input[type="password" i]'])) ||
      (await findInputByHeuristics(page, ['pass']));

    if (!userSelector || !passSelector) {
      await dumpDebug(page, 'no-inputs');
      throw new Error('Login inputs not found');
    }

    await page.click(userSelector).catch(() => {});
    await page.keyboard.type(email, { delay: 15 });
    await page.click(passSelector).catch(() => {});
    await page.keyboard.type(password, { delay: 15 });

    const submitCandidates = [
      'button[type="submit"]',
      'form button.btn-primary',
      'button.login-submit',
      'form button:not([disabled])',
    ];
    let submitted = false;
    for (const sel of submitCandidates) {
      if (await page.$(sel)) {
        if (DEBUG) console.log(tag, 'click submit', sel);
        await Promise.race([
          (async () => {
            await page.click(sel).catch(() => {});
            // networkidle0 can hang with open SSE/long polling -> use DOMContentLoaded fallback
            await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => {});
          })(),
          wait(5000),
        ]);
        submitted = true;
        break;
      }
    }
    if (!submitted) {
      await page.focus(passSelector).catch(() => {});
      await page.keyboard.press('Enter');
      await wait(2000);
    }

    const success = await (async () => {
      try {
        await page.waitForFunction(
          () =>
            document.cookie.includes('auth') ||
            document.cookie.includes('session') ||
            !!document.querySelector('[data-testing-id="user-info"]'),
          { timeout: 5000 }
        );
        return true;
      } catch {
        return isLoggedIn(page);
      }
    })();

    if (success) {
      if (DEBUG) console.log(tag, 'login success');
      loginDone = true;
      try {
        const ck = await page.cookies();
        if (ck?.length) {
          ensureDir(path.dirname(COOKIE_FILE));
          fs.writeFileSync(COOKIE_FILE, JSON.stringify(ck, null, 2));
          if (DEBUG) console.log(tag, 'cookies saved');
        }
      } catch (e) {
        if (DEBUG) console.log(tag, 'could not save cookies', e.message);
      }
    } else {
      // dump only on last attempt to reduce noise
      if (attempt === MAX_RETRIES) await dumpDebug(page, `failed-attempt-${attempt}`);
      if (DEBUG) console.log(tag, 'login uncertain');
    }
  } catch (e) {
    if (DEBUG) console.log(tag, 'error', e.message);
  } finally {
    await page.close().catch(() => {});
  }
}

async function ensureLogin(browser, email, password) {
  if (loginDone || loginInProgress) return;
  loginInProgress = true;
  for (let i = 1; i <= MAX_RETRIES && !loginDone; i++) {
    await attemptLogin(browser, email, password, i);
    if (!loginDone) await wait(500 * i);
  }
  loginInProgress = false;
}

/**
 * @param {import('puppeteer').Browser} browser
 * @param {{url: string}} context
 */
module.exports = async (browser, context) => {
  const { url } = context;
  if (typeof url !== 'string') return;
  const needsAuth = PROTECTED_PATHS.some(p => url.includes(p));
  if (!needsAuth) return;

  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;
  if (!email || !password) {
    console.warn('[LHCI-AUTH] Missing creds — skip login');
    return;
  }

  // Attempt cookie reuse first
  tryLoadCookies();
  await applyLoadedCookies(browser);

  try {
    const pages = await browser.pages();
    for (const p of pages) {
      if (await isLoggedIn(p)) {
        loginDone = true;
        if (DEBUG) console.log('[LHCI-AUTH] Session already active');
        return;
      }
    }
  } catch {}

  await ensureLogin(browser, email, password);
};

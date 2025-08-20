// Minimal robust Puppeteer login helper for LHCI.
// Tries to reuse cookies, validates session cheaply, retries a few times with stable selectors.
const fs = require('fs');
const path = require('path');

const ORIGIN = process.env.LHCI_BASE_ORIGIN || 'http://localhost:4200';
const LOGIN_URL = ORIGIN.replace(/\/$/, '') + '/login';
const GUARDED = ['/account', '/login'];
const COOKIE_PATH = '.lighthouseci/auth-cookies.json';
const DEBUG = process.env.LHCI_LOGIN_DEBUG === '1';
const RETRIES = 2;

let sessionReady = false;
let loading = false;

function log(...a) {
  if (DEBUG) console.log('[LHCI-AUTH]', ...a);
}

async function loadCookiesIfAny(browser) {
  if (!fs.existsSync(COOKIE_PATH)) return false;
  try {
    const cookies = JSON.parse(fs.readFileSync(COOKIE_PATH, 'utf-8'));
    const page = (await browser.pages())[0] || (await browser.newPage());
    await page.goto(ORIGIN, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
    await page.browserContext().addCookies(cookies);
    log('cookies applied');
    return true;
  } catch (e) {
    log('cookie load failed', e.message);
    return false;
  }
}

async function isAuthenticated(page) {
  try {
    const ck = await page.cookies();
    return ck.some(c => /auth|session/i.test(c.name));
  } catch {
    return false;
  }
}

async function attempt(browser, email, password, n) {
  const page = await browser.newPage();
  log(`login attempt ${n}`);
  try {
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const userSelCandidates = [
      'input[name="login"]',
      'input[formcontrolname="login"]',
      'input[type="email"]',
      '#login',
    ];
    const passSelCandidates = [
      'input[name="password"]',
      'input[formcontrolname="password"]',
      'input[type="password"]',
      '#password',
    ];
    const submitSelCandidates = ['button[type="submit"]', 'form button.btn-primary'];

    const pick = async list => {
      for (const sel of list) {
        if (await page.$(sel)) return sel;
      }
    };

    const userSel = await pick(userSelCandidates);
    const passSel = await pick(passSelCandidates);
    if (!userSel || !passSel) throw new Error('inputs not found');
    await page.click(userSel);
    await page.keyboard.type(email, { delay: 10 });
    await page.click(passSel);
    await page.keyboard.type(password, { delay: 10 });

    const submitSel = await pick(submitSelCandidates);
    if (submitSel) {
      await Promise.race([
        (async () => {
          await page.click(submitSel).catch(() => {});
          await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => {});
        })(),
        new Promise(r => setTimeout(r, 6000)),
      ]);
    } else {
      await page.keyboard.press('Enter');
      await new Promise(r => setTimeout(r, 1500));
    }

    if (await isAuthenticated(page)) {
      sessionReady = true;
      try {
        fs.mkdirSync(path.dirname(COOKIE_PATH), { recursive: true });
        fs.writeFileSync(COOKIE_PATH, JSON.stringify(await page.cookies(), null, 2));
        log('cookies saved');
      } catch (e) {
        log('save cookies failed', e.message);
      }
    }
  } catch (e) {
    log('attempt failed', e.message);
  } finally {
    await page.close().catch(() => {});
  }
}

async function ensureLogin(browser) {
  if (sessionReady || loading) return; // avoid duplicate work
  loading = true;
  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;
  if (!email || !password) {
    log('missing credentials');
    loading = false;
    return;
  }
  await loadCookiesIfAny(browser);
  if (!sessionReady) {
    for (let i = 1; i <= RETRIES && !sessionReady; i++) {
      await attempt(browser, email, password, i);
    }
  }
  loading = false;
}

module.exports = async (browser, context) => {
  if (!context?.url || !GUARDED.some(p => context.url.includes(p))) return;
  await ensureLogin(browser);
};

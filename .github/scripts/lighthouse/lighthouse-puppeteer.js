const fs = require('fs');
const path = require('path');

const LOGIN_URL = 'http://localhost:4200/login';
const PROTECTED_PATHS = ['/account', '/account/orders', '/account/addresses', '/login'];

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function ensureDir(p) {
  try {
    fs.mkdirSync(p, { recursive: true });
  } catch {}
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

async function login(browser, email, password) {
  const page = await browser.newPage();
  try {
    await wait(1500);
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitAngularStable(page, 12000);

    const cookieButton = await first(page, [
      'button[aria-label*="accept"]',
      'button.cookie-accept',
      'button#acceptAll',
    ]);
    if (cookieButton) {
      try {
        await page.click(cookieButton);
        await wait(300);
      } catch {}
    }

    let userSelector =
      (await first(page, ['input[name="login"]', '#login', 'input[formcontrolname="login"]'])) ||
      (await first(page, ['input[type="email"]'])) ||
      (await findInputByHeuristics(page, ['login', 'user', 'email']));
    let passSelector =
      (await first(page, ['input[name="password"]', '#password', 'input[formcontrolname="password"]'])) ||
      (await first(page, ['input[type="password"]'])) ||
      (await findInputByHeuristics(page, ['pass']));

    if (!userSelector || !passSelector) {
      await dumpDebug(page, 'no-inputs');
      throw new Error('Login Felder nicht gefunden');
    }

    await page.type(userSelector, email, { delay: 20 });
    await page.type(passSelector, password, { delay: 20 });

    const deepSelector =
      '#main-content > ng-component > div > div:nth-child(1) > div > div > ish-identity-provider-login > ish-login-form > form > div > div.offset-md-3.col-md-auto > button';

    const submitCandidates = [
      'button[type="submit"]',
      'form button.btn-primary',
      'button.login-submit',
      deepSelector,
      'form button:not([disabled])',
    ];

    let clicked = false;
    for (const sel of submitCandidates) {
      if (await page.$(sel)) {
        await Promise.all([
          page.click(sel).catch(() => {}),
          page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }).catch(() => {}),
        ]);
        clicked = true;
        break;
      }
    }
    if (!clicked) {
      await page.focus(passSelector);
      await page.keyboard.press('Enter');
      await wait(2000);
    }

    let success = false;
    try {
      await page.waitForFunction(
        () =>
          document.cookie.includes('auth') ||
          document.cookie.includes('session') ||
          !!document.querySelector('[data-testing-id="user-info"]'),
        { timeout: 8000 }
      );
      success = true;
    } catch {
      const cookies = await page.cookies();
      success = cookies.some(c => /auth|session/i.test(c.name));
    }

    if (!success) {
      await dumpDebug(page, 'post-submit');
      console.log('[LHCI-AUTH] Login unsicher (Session nicht bestätigt)');
    } else {
      console.log('[LHCI-AUTH] Login success');
    }
  } catch (e) {
    console.error('[LHCI-AUTH] Login failed:', e.message);
  } finally {
    await page.close();
  }
}

/**
 * @param {import('puppeteer').Browser} browser
 * @param {{url: string}} context
 */
module.exports = async (browser, context) => {
  const { url } = context;
  console.log('[LHCI-AUTH] Check URL:', url);
  if (typeof url !== 'string') return;

  const needsAuth = PROTECTED_PATHS.some(p => url.includes(p));
  if (!needsAuth) return;

  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;
  if (!email || !password) {
    console.warn('[LHCI-AUTH] Missing creds — skip login');
    return;
  }

  // Session-Check
  const pages = await browser.pages();
  const hasSession = await (async () => {
    try {
      if (!pages.length) return false;
      const cookies = await pages[0].cookies();
      return cookies.some(c => /auth|session/i.test(c.name));
    } catch {
      return false;
    }
  })();

  if (!hasSession) {
    await login(browser, email, password);
  } else {
    console.log('[LHCI-AUTH] Reuse existing session');
  }
};

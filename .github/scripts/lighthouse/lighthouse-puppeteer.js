const LOGIN_URL = 'http://localhost:4200/login';
const PROTECTED_PATHS = ['/account', '/account/orders', '/account/addresses', '/login'];

async function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function tryWaitFor(page, selectors, timeoutPer = 4000) {
  for (const sel of selectors) {
    try {
      await page.waitForSelector(sel, { timeout: timeoutPer });
      return sel;
    } catch {
      /* continue */
    }
  }
  throw new Error('None of selectors appeared: ' + selectors.join(', '));
}

async function login(browser, email, password) {
  const page = await browser.newPage();
  try {
    await wait(1000);
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });

    const userSelector = await tryWaitFor(page, [
      'input[name="login"]',
      'input#login',
      'input[formcontrolname="login"]',
    ]);
    const passSelector = await tryWaitFor(page, [
      'input[name="password"]',
      'input#password',
      'input[formcontrolname="password"]',
    ]);

    await page.type(userSelector, email, { delay: 15 });
    await page.type(passSelector, password, { delay: 15 });

    const submitSelCandidates = ['button[type="submit"]', 'form button.btn-primary', 'button.login-submit'];
    for (const sel of submitSelCandidates) {
      if (await page.$(sel)) {
        await Promise.all([
          page.click(sel),
          page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }).catch(() => {}),
        ]);
        break;
      }
    }

    let success = false;
    try {
      await page.waitForSelector('[data-testing-id="user-info"]', { timeout: 8000 });
      success = true;
    } catch {
      const cookies = await page.cookies();
      success = cookies.some(c => /auth|session/i.test(c.name));
    }

    console.log(success ? '[LHCI-AUTH] Login success' : '[LHCI-AUTH] Login uncertain');
  } catch (err) {
    console.error('[LHCI-AUTH] Login failed:', err.message);
  } finally {
    await page.close();
  }
}

/**
 * @param {import('puppeteer').Browser} browser
 * @param {{url: string}} context
 */
module.exports = async (browser, context) => {
  let { url } = context;
  console.log('[LHCI-AUTH] Check URL:', url);

  if (typeof url !== 'string') return;

  const needsAuth = PROTECTED_PATHS.some(p => url.startsWith('http://') && url.includes(p));
  if (!needsAuth) return;

  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;
  if (!email || !password) {
    console.warn('[LHCI-AUTH] Missing creds — skip login');
    return;
  }

  const pages = await browser.pages();
  const hasSession = await (async () => {
    if (!pages.length) return false;
    try {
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

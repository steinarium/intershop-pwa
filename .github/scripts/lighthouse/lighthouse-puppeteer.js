const LOGIN_URL = 'http://localhost:4200/login';
const PROTECTED_PATHS = ['/account', '/account/orders', '/account/addresses'];

async function login(browser, email, password) {
  const page = await browser.newPage();
  try {
    await page.goto(LOGIN_URL, { waitUntil: 'networkidle0' });
    await page.waitForSelector('input[name="login"]', { timeout: 8000 });
    await page.type('input[name="login"]', email, { delay: 20 });
    await page.type('input[name="password"]', password, { delay: 20 });
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForSelector('[data-testing-id="user-info"]', { timeout: 10000 }),
    ]);
    console.log('Logged in for Lighthouse run');
  } catch (err) {
    console.error('Login failed:', err.message);
  } finally {
    await page.close();
  }
}

/**
 * @param {import('puppeteer').Browser} browser
 * @param {{url: string|object}} context
 */
module.exports = async (browser, context) => {
  let { url } = context;
  console.log('Checking if login is needed for:', url);

  if (url && typeof url === 'object') {
    if (url.url) {
      url = url.url;
    } else if (url.href) {
      url = url.href;
    } else {
      console.warn('⚠️ Provided context.url is an object without url/href. Skipping auth logic.');
      return;
    }
  }
  if (typeof url !== 'string') {
    console.warn('⚠️ context.url not a string. Got:', typeof url);
    return;
  }

  const needsAuth = PROTECTED_PATHS.some(p => url.includes(p));
  if (!needsAuth) return;

  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;
  if (!email || !password) {
    console.warn('Missing LIGHTHOUSE_TEST_EMAIL / LIGHTHOUSE_TEST_PASSWORD – skipping login.');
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
  }
};

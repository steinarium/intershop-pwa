const fs = require('fs');

/**
 * @param {puppeteer.Browser} browser
 * @param {{url: string, options: LHCI.CollectCommand.Options}} context
 */
async function setup(browser, { url, options }) {
  const page = await browser.newPage();

  const protectedUrls = ['/account', '/orders', '/addresses'];
  const needsAuth = protectedUrls.some(path => url.includes(path));

  if (needsAuth) {
    console.log('🔐 Performing login for protected URL:', url);

    const email = process.env.LIGHTHOUSE_TEST_EMAIL;
    const password = process.env.LIGHTHOUSE_TEST_PASSWORD;

    if (!email || !password) {
      console.warn('⚠️ Missing authentication credentials in environment variables');
      await page.close();
      return;
    }

    try {
      await page.goto('http://localhost:4200/login', { waitUntil: 'networkidle0' });

      await page.waitForSelector('input[name="login"]', { timeout: 5000 });
      await page.type('input[name="login"]', email);
      await page.type('input[name="password"]', password);

      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testing-id="user-info"]', { timeout: 10000 });

      console.log('✅ Login successful');
    } catch (error) {
      console.error('❌ Login failed:', error.message);
    }
  }

  await page.close();
}

module.exports = { setup };

const puppeteer = require('puppeteer');

async function loginAndSaveCookies() {
  const browser = await puppeteer.launch();
  const page = await browser.newPage();

  const email = process.env.LIGHTHOUSE_TEST_EMAIL;
  const password = process.env.LIGHTHOUSE_TEST_PASSWORD;

  await page.goto('http://localhost:4200/login');

  await page.type('input[name="login"]', email);
  await page.type('input[name="password"]', password);

  await page.click('button[type="submit"]');

  await page.waitForNavigation();

  const cookies = await page.cookies();
  require('fs').writeFileSync('./cookies.json', JSON.stringify(cookies));

  await browser.close();
}

module.exports = { loginAndSaveCookies };

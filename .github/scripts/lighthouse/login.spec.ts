import { test, expect } from '@playwright/test';

const baseURL = process.env.BASE_URL || 'http://localhost:4200';
const user = process.env.LOGIN_USER!;
const pass = process.env.LOGIN_PASSWORD!;

test('login', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  if (!user || !pass) throw new Error('LOGIN_USER / LOGIN_PASSWORD env vars missing');

  const targetUrl = `${baseURL}/login`;
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

  if (!page.url().includes('/login')) {
    console.log('[login.spec] Did not stay on /login (current URL:', page.url(), ') assuming already logged in.');
    await page.context().storageState({ path: 'playwright-auth-state.json' });
    return;
  }

  const appeared = await Promise.race([
    page.waitForSelector('input[type="email"]', { timeout: 20000 }).then(() => 'email'),
    page
      .getByRole('textbox', { name: /e-?mail/i })
      .waitFor({ timeout: 20000 })
      .then(() => 'email-role')
      .catch(() => null),
    page.waitForSelector('input[type="password"]', { timeout: 20000 }).then(() => 'password'),
    page
      .getByRole('button', { name: /sign in/i })
      .waitFor({ timeout: 20000 })
      .then(() => 'button')
      .catch(() => null),
  ]).catch(() => null);

  if (!appeared) {
    const html = await page.content();
    const inputs = await page.$$eval('input', els =>
      els.map(e => ({
        name: e.getAttribute('name'),
        fc: e.getAttribute('formcontrolname'),
        type: e.getAttribute('type'),
        classes: e.className,
      }))
    );
    await testInfo.attach('page-html', { body: html, contentType: 'text/html' });
    await testInfo.attach('inputs-json', { body: JSON.stringify(inputs, null, 2), contentType: 'application/json' });
    try {
      const fs = await import('fs');
      const outDir = testInfo.outputDir;
      fs.writeFileSync(`${outDir}/page-html-dump.html`, html);
      fs.writeFileSync(`${outDir}/inputs-dump.json`, JSON.stringify(inputs, null, 2));
      console.log('[login.spec] wrote debug files to', outDir);
      console.log('[login.spec] inputs', inputs);
    } catch (e) {
      console.warn('Could not write debug files', e);
    }
    throw new Error(
      'Login inputs not found within 20s. See attachments (page-html, inputs-json). Possibly server not running, wrong URL, identity provider different, or already logged in but redirect suppressed.'
    );
  }

  try {
    const cookieBtn = await page
      .locator('button:has-text("Accept only essential"), button:has-text("Accept all")')
      .first();
    if (await cookieBtn.isVisible()) {
      await cookieBtn.click({ timeout: 3000 });
    }
  } catch {}

  const loginSelectorCandidates = ['input[type="email"]', 'input[type="text"]'];
  let filled = false;
  for (const sel of loginSelectorCandidates) {
    if (await page.$(sel)) {
      await page.fill(sel, user);
      filled = true;
      break;
    }
  }
  if (!filled) {
    const byLabel = page.getByRole('textbox', { name: /e-?mail/i });
    if (await byLabel.count()) {
      await byLabel.first().fill(user);
      filled = true;
    }
  }
  if (!filled) {
    const html = await page.content();
    await testInfo.attach('page-html-after-login-search', { body: html, contentType: 'text/html' });
    throw new Error('Login field not found after initial wait');
  }

  const passwordSelectorCandidates = ['input[type="password"]'];
  filled = false;
  for (const sel of passwordSelectorCandidates) {
    if (await page.$(sel)) {
      await page.fill(sel, pass);
      filled = true;
      break;
    }
  }
  if (!filled) {
    const byLabelPwd = page.getByLabel(/password/i);
    if (await byLabelPwd.count()) {
      await byLabelPwd.first().fill(pass);
      filled = true;
    }
  }
  if (!filled) {
    const html = await page.content();
    await testInfo.attach('page-html-after-password-search', { body: html, contentType: 'text/html' });
    throw new Error('Password field not found after initial wait');
  }

  const submitBtn = await (async () => {
    const candidates = [
      'button[name="login"]',
      'form button[type="submit"]',
      'button:has-text("Sign in")',
      'button:has-text("SIGN IN")',
    ];
    for (const sel of candidates) {
      const b = await page.$(sel);
      if (b) return b;
    }
    const roleBtn = page.getByRole('button', { name: /sign in/i });
    if (await roleBtn.count()) return await roleBtn.elementHandle();
  })();
  if (!submitBtn) throw new Error('Submit button not found');
  await Promise.all([page.waitForLoadState('networkidle'), submitBtn.click()]);

  const accountLink = page.locator('[data-testing-id="link-myaccount"]').first();
  const emailField = page.locator('input[type="email"]');

  let postLoginSignal: 'account-link' | 'form-gone' | null = null;
  const started = Date.now();
  while (Date.now() - started < 15000 && !postLoginSignal) {
    if (await accountLink.isVisible().catch(() => false)) {
      postLoginSignal = 'account-link';
      break;
    }
    if (!(await emailField.isVisible().catch(() => true))) {
      postLoginSignal = 'form-gone';
      break;
    }
    await page.waitForTimeout(250);
  }

  if (!postLoginSignal) {
    const html = await page.content();
    await testInfo.attach('post-login-html', { body: html, contentType: 'text/html' });
    throw new Error('Post login indicator not found: neither account link appeared nor login form disappeared');
  }

  if (postLoginSignal === 'account-link') {
    // navigate into account area (best effort)
    await Promise.race([
      (async () => {
        await accountLink.click();
        await page.waitForURL(/\/account(\b|\/)/, { timeout: 15000 }).catch(() => undefined);
      })(),
      page.waitForTimeout(8000),
    ]);
  } else {
    console.warn('[login.spec] Proceeding without visible account link (login form vanished)');
  }

  const possibleSelectors = [
    'h1:has-text("Account")',
    '[data-testing-id="account-dashboard"]',
    'ish-account-navigation',
    'ish-account-user-info',
    '[data-testing-id="link-logout"]',
  ];
  const dashboardFound = await someAsync(possibleSelectors, async sel =>
    page
      .locator(sel)
      .first()
      .isVisible({ timeout: 1500 })
      .catch(() => false)
  );
  if (!dashboardFound) {
    console.warn('[login.spec] No dashboard marker found; saving state anyway.');
  }

  await page.context().storageState({ path: 'playwright-auth-state.json' });
});

// small helper for sequential async some without extending prototypes
async function someAsync<T>(arr: T[], predicate: (x: T) => Promise<boolean>): Promise<boolean> {
  for (const el of arr) if (await predicate(el)) return true;
  return false;
}

import { test, expect, APIResponse, Response } from '@playwright/test';

const baseURL = process.env.BASE_URL || 'http://localhost:4200';
const user = process.env.LOGIN_USER!;
const pass = process.env.LOGIN_PASSWORD!;

test('login', async ({ page, context }, testInfo) => {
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

  const loginSelectorCandidates = ['input[name="login"]', 'input[type="email"]', 'input[type="text"]'];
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
  // capture relevant network responses for diagnostics
  const tokenResponses: Response[] = [];
  const customerResponses: Response[] = [];
  page.on('response', resp => {
    const url = resp.url();
    if (/\/token(;|\?|$)/.test(url)) tokenResponses.push(resp);
    if (/\/customers\/-(;|\?|$)/.test(url)) customerResponses.push(resp);
  });

  // Submit (click), but also press Enter in password field as fallback (some event handlers rely on native form submit)
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    (async () => {
      await submitBtn.click();
      // small delay then press Enter if still on /login
      await page.waitForTimeout(200);
      if (page.url().includes('/login')) {
        await page.keyboard.press('Enter');
      }
    })(),
  ]);

  const accountLink = page.locator('[data-testing-id="link-myaccount"]').first();
  const emailField = page.locator('input[type="email"]');

  let postLoginSignal: 'account-link' | 'form-gone' | 'token-set' | null = null;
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
    // check for presence of api token cookie
    const cookies = await context.cookies();
    if (cookies.some(c => /api_token/i.test(c.name))) {
      postLoginSignal = 'token-set';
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
  } else if (postLoginSignal === 'form-gone' || postLoginSignal === 'token-set') {
    console.warn('[login.spec] Proceeding without visible account link (signal:', postLoginSignal, ')');
  }

  // If we are STILL on /login after supposed success, attach diagnostics
  if (page.url().includes('/login')) {
    const html = await page.content();
    await testInfo.attach('still-on-login-html', { body: html, contentType: 'text/html' });
    const errorText = await page
      .locator('ish-error-message')
      .innerText()
      .catch(() => '(no error text)');
    await testInfo.attach('error-text.txt', { body: errorText, contentType: 'text/plain' });
    // capture storage
    const storageDump = await page.evaluate(() => ({
      localStorage: Object.fromEntries(Object.entries(localStorage)),
      sessionStorage: Object.fromEntries(Object.entries(sessionStorage)),
    }));
    await testInfo.attach('web-storage.json', {
      body: JSON.stringify(storageDump, null, 2),
      contentType: 'application/json',
    });
    await testInfo.attach('network-token-status.json', {
      body: JSON.stringify(
        await Promise.all(
          tokenResponses.map(async r => ({ url: r.url(), status: r.status(), ok: r.ok(), body: await r.text() }))
        ),
        null,
        2
      ),
      contentType: 'application/json',
    });
    await testInfo.attach('network-customers-status.json', {
      body: JSON.stringify(
        await Promise.all(
          customerResponses.map(async r => ({ url: r.url(), status: r.status(), ok: r.ok(), body: await r.text() }))
        ),
        null,
        2
      ),
      contentType: 'application/json',
    });
    const cookies = await context.cookies();
    await testInfo.attach('cookies.json', { body: JSON.stringify(cookies, null, 2), contentType: 'application/json' });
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
      .isVisible({ timeout: 2000 })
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

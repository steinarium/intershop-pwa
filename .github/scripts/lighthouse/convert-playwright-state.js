const fs = require('fs');
const path = require('path');

const IN_FILE = 'playwright-auth-state.json';
const OUT_DIR = '.lighthouseci';
const OUT_FILE = path.join(OUT_DIR, 'auth-cookies.json');

(async () => {
  if (!fs.existsSync(IN_FILE)) {
    console.error('[convert-playwright-state] Input file missing:', IN_FILE);
    process.exit(1);
  }
  try {
    const state = JSON.parse(fs.readFileSync(IN_FILE, 'utf-8'));
    const cookies = state.cookies || [];
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(OUT_FILE, JSON.stringify(cookies, null, 2));
    console.log(`[convert-playwright-state] Wrote ${cookies.length} cookies to ${OUT_FILE}`);
  } catch (e) {
    console.error('[convert-playwright-state] Failed:', e.message);
    process.exit(1);
  }
})();

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.env.TARGET_URL || 'https://fridaynightfunkin.fandom.com/wiki/The_Remains_of_Spooner_Street';
const OUT = path.join(__dirname, 'out');
const ASSETS = path.join(OUT, 'assets');

function safeName(u) {
  try {
    const p = new global.URL(u).pathname.split('/').pop() || 'img';
    return p.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  } catch (e) { return 'img_' + Math.random().toString(36).slice(2, 10); }
}

(async () => {
  fs.mkdirSync(ASSETS, { recursive: true });
  const browser = await chromium.launch({
    headless: false,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox'],
  });
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1366, height: 900 },
    locale: 'en-US',
  });
  const page = await ctx.newPage();
  let ok = false;
  try {
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(
      () => { const el = document.querySelector('#mw-content-text'); return el && el.innerText && el.innerText.trim().length > 200; },
      null, { timeout: 90000 }
    );
    ok = true;
  } catch (e) {
    console.log('wait failed:', e.message);
  }
  await page.waitForTimeout(2500);

  const title = await page.title();
  const html = await page.content();
  fs.writeFileSync(path.join(OUT, 'full.html'), html);

  let article = '';
  let srcs = [];
  if (ok) {
    article = await page.evaluate(() => {
      const el = document.querySelector('#mw-content-text');
      return el ? el.innerHTML : '';
    });
    srcs = await page.evaluate(() => Array.from(document.querySelectorAll('#mw-content-text img'))
      .map(i => i.src).filter(s => s && s.startsWith('http') && !s.startsWith('data:')));
  }

  const map = {};
  let i = 0;
  for (const s of [...new Set(srcs)]) {
    try {
      const r = await ctx.request.get(s, { timeout: 30000 });
      if (!r.ok()) { console.log('img fail', r.status(), s); continue; }
      i += 1;
      const name = i + '_' + safeName(s);
      fs.writeFileSync(path.join(ASSETS, name), await r.body());
      map[s] = 'assets/' + name;
    } catch (e) { console.log('img err', s, e.message); }
  }

  let rewritten = article;
  for (const [from, to] of Object.entries(map)) {
    rewritten = rewritten.split(from).join(to);
  }
  // 正文里残留的 fandom 链接改写为绝对原站链接（不影响阅读）
  fs.writeFileSync(path.join(OUT, 'article.html'), rewritten);
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({
    title, url: URL, fetchedAt: new Date().toISOString(), success: ok,
    images: Object.keys(map).length, articleChars: rewritten.length,
  }, null, 2));

  console.log('done. success=' + ok + ' chars=' + rewritten.length + ' imgs=' + Object.keys(map).length);
  await browser.close();
})();

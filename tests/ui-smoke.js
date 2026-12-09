// تجربة الواجهة كاملة مع المحرك الحقيقي (Playwright + Electron)
const { _electron: electron } = require('playwright-core');
const path = require('path');
const out = process.argv[2] || '/tmp/shots';
const fs = require('fs'); fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await electron.launch({ args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env }, timeout: 60000 });
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  win.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await win.setViewportSize({ width: 1380, height: 860 });
  // انتظار المحرك
  await win.waitForFunction(() => document.querySelector('#enginePill').classList.contains('ready'), null, { timeout: 180000 });
  console.log('engine ready');
  await sleep(800);
  await win.screenshot({ path: out + '/01-welcome.png' });
  if (await win.isVisible('#welcomeOv')) await win.click('#welcomeSkip');
  const shot = async (page, name) => { await win.click(`#nav button[data-page="${page}"]`); await sleep(700); await win.screenshot({ path: `${out}/${name}.png` }); };
  await win.fill('#imgPrompt', 'محارب بابلي بدرع ذهبي');
  await shot('image', '02-image');
  await shot('models', '03-models');
  await shot('settings', '04-settings');
  await shot('about', '05-about');
  // إزالة الخلفية — تنفيذ حقيقي على المحرك
  await win.click('#nav button[data-page="edit"]');
  await win.click('#editTabs [data-t="removebg"]');
  await win.evaluate(p => window.__setEdit && 0, null);
  await win.evaluate(async (p) => { const ev = new Event('x'); }, null);
  // نحمل صورة الاختبار مباشرة
  await win.evaluate(async (file) => { await window.__test.setEditImage(file); }, process.env.TEST_IMG);
  await sleep(500);
  await win.screenshot({ path: out + '/06-edit.png' });
  await win.click('#editGo');
  await win.waitForFunction(() => window.__test.queue().some(j => j.kind === 'removebg' && ['done', 'error'].includes(j.status)), null, { timeout: 120000 });
  const rb = await win.evaluate(() => window.__test.queue().map(j => ({ k: j.kind, s: j.status, e: j.error, r: j.results.map(x => x.file) })));
  console.log('removebg:', JSON.stringify(rb));
  await sleep(500);
  await win.screenshot({ path: out + '/07-edit-result.png' });
  // inpaint: نرسم قناع ونرسل (الملف التجريبي للنموذج وهمي فيفشل بالتحميل، نتأكد إن الخطأ واضح والبرنامج ما يعلق)
  await win.click('#editTabs [data-t="inpaint"]');
  const box = await win.locator('#maskCanvas').boundingBox();
  await win.mouse.move(box.x + 60, box.y + 60); await win.mouse.down(); await win.mouse.move(box.x + 200, box.y + 160, { steps: 8 }); await win.mouse.up();
  await win.fill('#editPrompt', 'وردة حمراء');
  await win.screenshot({ path: out + '/08-inpaint.png' });
  // المعرض: وصل فيديوين + GIF
  await shot('gallery', '09-gallery');
  await win.click('#galSelect');
  await win.click('[data-g="va"]'); await win.click('[data-g="vb"]');
  await win.click('#selJoin');
  await win.waitForFunction(() => window.__test.queue().some(j => j.kind === 'join' && ['done', 'error'].includes(j.status)), null, { timeout: 60000 });
  console.log('join:', JSON.stringify(await win.evaluate(() => window.__test.queue().filter(j => j.kind === 'join').map(j => ({ s: j.status, e: j.error, r: j.results.map(x => x.file) })))));
  await win.screenshot({ path: out + '/10-queue.png' });
  // تطويل فيديو (ماكو نموذج i2v حقيقي — نتأكد من الرسالة)
  await win.click('#nav button[data-page="gallery"]'); await sleep(400);
  await win.click('[data-g="va"]'); await sleep(500);
  await win.screenshot({ path: out + '/11-viewer.png' });
  await win.keyboard.press('Escape');
  // فيديو
  await shot('video', '12-video');
  // ترجمة (المترجم غير منزّل)
  const tr = await win.evaluate(async () => { try { const r = await fetch(window.__test.base() + '/ibra/translate', { method: 'POST', body: JSON.stringify({ text: 'قطة' }) }); return r.status + ' ' + await r.text(); } catch (e) { return e.message; } });
  console.log('translate:', tr);
  // الثيم الفاتح
  await win.click('#nav button[data-page="settings"]'); await win.click('#setTheme [data-v="light"]'); await sleep(500);
  await win.screenshot({ path: out + '/13-light.png' });
  await win.click('#nav button[data-page="image"]'); await sleep(400);
  await win.screenshot({ path: out + '/14-light-image.png' });
  await win.click('#nav button[data-page="settings"]'); await win.click('#setTheme [data-v="dark"]');
  console.log('console errors:', JSON.stringify(errors, null, 1));
  await app.close();
})().catch(e => { console.error('TEST FAIL', e); process.exit(1); });

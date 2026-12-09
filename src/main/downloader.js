// منزّل الملفات الكبيرة مع استئناف إذا انقطع النت
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

let netFetch = globalThis.fetch;
try { const { net } = require('electron'); if (net && net.fetch) netFetch = net.fetch.bind(net); } catch (_) { /* خارج Electron */ }

const sleep = ms => new Promise(r => setTimeout(r, ms));

class Downloader extends EventEmitter {
  constructor() { super(); this.jobs = new Map(); }

  isActive(id) { return this.jobs.has(id); }

  cancel(id) {
    const j = this.jobs.get(id);
    if (j) { j.cancelled = true; j.ctrl && j.ctrl.abort(); }
  }

  // files: [{dest, urls, size, optional}]
  async downloadAll(id, files) {
    if (this.jobs.has(id)) return;
    const job = { cancelled: false, ctrl: null };
    this.jobs.set(id, job);
    const total = files.reduce((a, f) => a + (f.size || 0), 0);
    let doneBytes = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (fs.existsSync(f.dest)) { doneBytes += f.size || fs.statSync(f.dest).size; continue; }
        await this._one(job, f, (rec, speed, ftotal) => {
          this.emit('progress', { id, file: path.basename(f.dest), index: i, count: files.length,
            received: doneBytes + rec, total: Math.max(total, doneBytes + (ftotal || 0)), speed });
        });
        doneBytes += f.size || (fs.existsSync(f.dest) ? fs.statSync(f.dest).size : 0);
      }
      this.emit('done', { id });
    } catch (e) {
      if (job.cancelled) this.emit('cancelled', { id });
      else this.emit('error', { id, error: e.message || String(e) });
    } finally {
      this.jobs.delete(id);
    }
  }

  async _one(job, f, onProg) {
    fs.mkdirSync(path.dirname(f.dest), { recursive: true });
    const part = f.dest + '.part';
    let lastErr;
    for (const url of f.urls) {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (job.cancelled) throw new Error('cancelled');
        try {
          await this._stream(job, url, part, onProg);
          fs.renameSync(part, f.dest);
          return;
        } catch (e) {
          lastErr = e;
          if (job.cancelled) throw e;
          if (e.fatal) break;          // رابط غير صالح — نجرب الرابط البديل
          await sleep(Math.min(30000, 2000 * (attempt + 1)));  // انقطاع — ننتظر ونكمل من نفس النقطة
        }
      }
    }
    if (f.optional) return;
    throw lastErr || new Error('فشل التنزيل');
  }

  async _stream(job, url, part, onProg) {
    let start = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const ctrl = new AbortController();
    job.ctrl = ctrl;
    let stall = setTimeout(() => ctrl.abort(), 60000);
    const headers = { 'User-Agent': 'IBRA-AI-STUDIO/1.0' };
    if (start > 0) headers.Range = `bytes=${start}-`;
    const res = await netFetch(url, { headers, signal: ctrl.signal, redirect: 'follow' });
    if (res.status === 416) { clearTimeout(stall); return; }   // الملف مكتمل أصلاً
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      clearTimeout(stall);
      const e = new Error(res.status === 404 ? 'الملف غير موجود على السيرفر' : 'السيرفر يرفض التنزيل (يحتاج تسجيل)');
      e.fatal = true; throw e;
    }
    if (!res.ok) { clearTimeout(stall); throw new Error('خطأ من السيرفر ' + res.status); }
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/html')) { clearTimeout(stall); const e = new Error('الرابط رجّع صفحة بدل ملف'); e.fatal = true; throw e; }
    if (res.status === 200 && start > 0) start = 0;             // السيرفر ما يدعم الاستئناف
    const len = parseInt(res.headers.get('content-length') || '0', 10);
    const total = len ? start + len : 0;
    const out = fs.createWriteStream(part, { flags: start > 0 ? 'a' : 'w' });
    let received = start, lastT = Date.now(), lastB = received, speed = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(stall); stall = setTimeout(() => ctrl.abort(), 60000);
        if (!out.write(Buffer.from(value))) await new Promise(r => out.once('drain', r));
        received += value.length;
        const now = Date.now();
        if (now - lastT > 500) { speed = (received - lastB) / ((now - lastT) / 1000); lastT = now; lastB = received; onProg(received, speed, total); }
      }
    } finally {
      clearTimeout(stall);
      await new Promise(r => out.end(r));
    }
    if (total && received < total) throw new Error('انقطع التنزيل');
    onProg(received, 0, total);
  }
}

module.exports = { Downloader };

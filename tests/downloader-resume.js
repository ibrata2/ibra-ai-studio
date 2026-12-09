// تجربة الاستئناف: السيرفر يقطع الاتصال بنص التنزيل، والمنزّل لازم يكمل من نفس النقطة
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { Downloader } = require('../src/main/downloader');
const data = crypto.randomBytes(3 * 1024 * 1024);
let drops = 0, rangeHits = 0;
const srv = http.createServer((req, res) => {
  if (req.url === '/redir') { res.writeHead(302, { Location: '/file.bin' }); return res.end(); }
  if (req.url === '/missing') { res.writeHead(404); return res.end(); }
  let start = 0;
  const m = /bytes=(\d+)-/.exec(req.headers.range || '');
  if (m) { start = +m[1]; rangeHits++; res.writeHead(206, { 'Content-Length': data.length - start, 'Content-Range': `bytes ${start}-${data.length - 1}/${data.length}`, 'Content-Type': 'application/octet-stream' }); }
  else res.writeHead(200, { 'Content-Length': data.length, 'Content-Type': 'application/octet-stream' });
  const chunk = data.subarray(start);
  if (drops < 2) { drops++; res.write(chunk.subarray(0, 700000)); setTimeout(() => req.socket.destroy(), 50); return; }   // قطع متعمد
  res.end(chunk);
});
srv.listen(0, async () => {
  const port = srv.address().port, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
  const d = new Downloader();
  const dest = path.join(dir, 'm', 'model.safetensors');
  d.on('error', e => { console.log('ERROR', e); process.exit(1); });
  d.on('done', () => {
    const ok = Buffer.compare(fs.readFileSync(dest), data) === 0;
    console.log(ok ? `✔ الملف كامل وسليم بعد ${drops} انقطاع، استئناف بـ Range ${rangeHits} مرة` : '✘ الملف تالف');
    process.exit(ok && rangeHits >= 2 ? 0 : 1);
  });
  // رابط أول مفقود ← يجرب البديل (مع تحويل)
  d.downloadAll('t', [{ dest, urls: [`http://127.0.0.1:${port}/missing`, `http://127.0.0.1:${port}/redir`], size: data.length }]);
});

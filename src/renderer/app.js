// IBRA AI STUDIO — منطق الواجهة
// برمجة وتطوير ابراهيم الخزرجي
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const WF = window.IbraWF;
const api = window.ibra;

const S = {
  settings: null, hw: null, info: null, models: null,
  engine: { state: 'idle', port: null },
  gallery: [], queue: [], running: null,
  clientId: 'ibra-' + Math.random().toString(36).slice(2),
  ws: null, wsWaiters: new Map(),
  dl: {},             // تقدم التنزيل لكل حزمة
  edit: { tab: 'img2img', src: null, img: null, mode: 'paint' },
  vid: { tab: 't2v', src: null },
  loras: { img: [] },
  translateWarned: false
};

// ------------------------------------------------------------------ أدوات
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fileUrl = p => 'file:///' + String(p).replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
const fmtSize = b => '\u2066' + (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.round(b / 1e3) + ' KB') + '\u2069';
const fmtTime = s => { if (!isFinite(s) || s < 0) return '—'; s = Math.round(s); if (s < 60) return s + ' ث'; const m = Math.floor(s / 60); if (m < 60) return m + ' د ' + (s % 60) + ' ث'; return Math.floor(m / 60) + ' س ' + (m % 60) + ' د'; };
const hasAr = t => /[\u0600-\u06FF]/.test(t || '');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function toast(msg, type = '', ms = 4500) {
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function confirmBox(title, text, { okText = 'تمام', cancelText = 'إلغاء', again = false, danger = false } = {}) {
  return new Promise(res => {
    $('#cfTitle').textContent = title; $('#cfText').textContent = text;
    $('#cfOk').textContent = okText; $('#cfNo').textContent = cancelText; $('#cfNo').hidden = !cancelText;
    $('#cfOk').className = 'btn ' + (danger ? 'danger' : 'primary');
    $('#cfAgainWrap').hidden = !again; $('#cfAgain').checked = false;
    $('#confirmOv').hidden = false;
    const done = v => { $('#confirmOv').hidden = true; $('#cfOk').onclick = $('#cfNo').onclick = null; res(v ? { ok: true, again: $('#cfAgain').checked } : null); };
    $('#cfOk').onclick = () => done(true); $('#cfNo').onclick = () => done(false);
  });
}
function busy(text) { $('#busyOv').hidden = !text; if (text) $('#busyText').textContent = text; }

function segInit(el, onChange) {
  el.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    $$('button', el).forEach(x => x.classList.toggle('on', x === b));
    onChange && onChange(b.dataset.v);
  });
}
const segVal = el => ($('button.on', el) || {}).dataset?.v;
function segSet(el, v) { $$('button', el).forEach(x => x.classList.toggle('on', x.dataset.v === String(v))); }
function chipsInit(el, items, val, onChange) {
  el.innerHTML = Object.entries(items).map(([k, v]) => `<button type="button" data-v="${k}" class="${k === val ? 'on' : ''}">${esc(typeof v === 'string' ? v : v.label)}</button>`).join('');
  segInit(el, onChange);
}

// ------------------------------------------------------------------ التنقل
function go(page) {
  $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  if (page === 'gallery') renderGallery();
  if (page === 'models') refreshModels();
  if (page === 'settings') renderSettings();
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('button[data-page]'); if (b) go(b.dataset.page); });

// ------------------------------------------------------------------ الثيم
function applyTheme(isDark) {
  const t = S.settings.theme;
  const dark = t === 'system' ? isDark : t === 'dark';
  document.documentElement.classList.toggle('light', !dark);
}
api.onTheme(d => applyTheme(d));

// ------------------------------------------------------------------ المحرك
const ENGINE_TXT = { idle: 'المحرك متوقف', 'needs-setup': 'يحتاج تجهيز', setup: 'جاري التجهيز…', starting: 'يشتغل المحرك…', ready: 'المحرك جاهز', stopped: 'المحرك متوقف', error: 'خطأ بالمحرك' };
function setEngine(s) {
  S.engine = { ...S.engine, ...s };
  const pill = $('#enginePill');
  pill.className = 'pill ' + ({ ready: 'ready', starting: 'busy', setup: 'busy', error: 'err', 'needs-setup': 'err' }[s.state] || '');
  $('span', pill).textContent = ENGINE_TXT[s.state] + (s.state === 'ready' && s.mode === 'novram' ? ' (وضع أخف)' : '');
  if (s.state === 'ready') { connectWs(); processQueue(); }
  if (s.state === 'needs-setup') showSetup();
  if (s.state === 'error' && s.error) {
    toast(s.error, 'bad', 9000);
    if (!$('#setupOv').hidden) { $('#setupGo').hidden = false; $('#setupGo').textContent = 'إعادة المحاولة'; $('#setupLog').hidden = false; $('#setupText').textContent = s.error; }
  }
  if (s.note) toast(s.note, 'warn');
  if (s.state === 'starting' && !$('#setupOv').hidden) stepMark('start');
  if (s.state === 'ready' && !$('#setupOv').hidden) { stepMark('done'); setTimeout(() => { $('#setupOv').hidden = true; maybeWelcome(); }, 700); }
}
api.onEngine(setEngine);
const base = () => `http://127.0.0.1:${S.engine.port}`;

function connectWs() {
  if (S.ws && S.ws.readyState <= 1 && S.ws._port === S.engine.port) return;
  try { S.ws && S.ws.close(); } catch (_) { }
  const ws = new WebSocket(`ws://127.0.0.1:${S.engine.port}/ws?clientId=${S.clientId}`);
  ws._port = S.engine.port;
  ws.onmessage = ev => { if (typeof ev.data !== 'string') return; let m; try { m = JSON.parse(ev.data); } catch (_) { return; } onWsMessage(m); };
  ws.onclose = () => { if (S.engine.state === 'ready') setTimeout(connectWs, 1500); };
  S.ws = ws;
}

function onWsMessage(m) {
  const d = m.data || {};
  const w = d.prompt_id && S.wsWaiters.get(d.prompt_id);
  if (!w) return;
  if (m.type === 'progress') w.onProgress(d.value, d.max, d.node);
  else if (m.type === 'executing' && d.node) w.onNode(d.node);
  else if (m.type === 'execution_success' || (m.type === 'executing' && d.node === null)) w.resolve();
  else if (m.type === 'execution_error') w.reject(Object.assign(new Error(d.exception_message || 'خطأ'), { type: d.exception_type, node: d.node_type }));
  else if (m.type === 'execution_interrupted') w.reject(Object.assign(new Error('تم الإيقاف'), { interrupted: true }));
}

async function cf(path, opt = {}) {
  const r = await fetch(base() + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } });
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch (_) { j = { raw: txt }; }
  if (!r.ok) throw Object.assign(new Error(j.error?.message || j.error || ('HTTP ' + r.status)), { status: r.status, body: j });
  return j;
}
async function uploadBlob(blob, name) {
  const fd = new FormData();
  fd.append('image', blob, name); fd.append('overwrite', 'true');
  const r = await fetch(base() + '/upload/image', { method: 'POST', body: fd });
  if (!r.ok) throw new Error('فشل رفع الصورة للمحرك');
  const j = await r.json();
  return j.subfolder ? j.subfolder + '/' + j.name : j.name;
}
async function translate(text) {
  if (!S.settings.autoTranslate || !hasAr(text)) return text;
  try { return (await cf('/ibra/translate', { method: 'POST', body: JSON.stringify({ text }) })).text; }
  catch (e) {
    if (!S.translateWarned) { S.translateWarned = true; toast('نموذج الترجمة غير منزّل — الوصف راح ينرسل بالعربي. نزّله من مدير النماذج للحصول على نتائج أدق.', 'warn', 8000); }
    return text;
  }
}

// ------------------------------------------------------------------ تجهيز المحرك
const STEP_ORDER = ['copy', 'torch', 'deps', 'start', 'done'];
function stepMark(step) {
  const idx = STEP_ORDER.indexOf(step);
  $$('#setupSteps div').forEach(d => {
    const i = STEP_ORDER.indexOf(d.dataset.s);
    d.className = i < idx ? 'done' : i === idx ? 'cur' : '';
  });
}
function showSetup() {
  $('#setupOv').hidden = false;
  $('#setupGo').hidden = false; $('#setupGo').textContent = 'ابدأ التجهيز';
}
$('#setupGo').onclick = async () => {
  $('#setupGo').hidden = true; $('#setupLog').hidden = true;
  stepMark('copy');
  try { await api.engineSetup(); } catch (e) { /* الخطأ يوصل عن طريق حالة المحرك */ }
};
$('#setupLog').onclick = () => api.engineLog();
api.onSetup(p => {
  if (p.step === 'pip') stepMark('torch');
  else if (STEP_ORDER.includes(p.step)) stepMark(p.step);
  const bar = $('#setupBar');
  if (p.total) { bar.parentElement.classList.remove('ind'); bar.style.width = Math.min(100, p.received / p.total * 100) + '%'; $('#setupText').textContent = `${fmtSize(p.received)} / ${fmtSize(p.total)}  ${p.text || ''}`; }
  else { bar.parentElement.classList.add('ind'); if (p.text) $('#setupText').textContent = p.text; }
  if (p.step === 'done') { bar.parentElement.classList.remove('ind'); bar.style.width = '100%'; }
});

// ------------------------------------------------------------------ النماذج
// يحول بيانات الحزم لنماذج قابلة للاستخدام
function usable() {
  const info = S.models; if (!info) return { image: [], video: [], upscale: [] };
  const P = id => info.packs.find(p => p.id === id);
  const inst = id => P(id) && P(id).status.installed;
  const out = { image: [], video: [], upscale: [], sd15: [] };
  for (const p of info.packs) {
    if (!p.status.installed) continue;
    const n = p.files.map(f => f.name);
    if (p.family === 'sd15' || p.family === 'sdxl') {
      const m = { id: p.id, name: p.name, family: p.family, files: { ckpt: n[0] }, pack: p };
      out.image.push(m); if (p.family === 'sd15') out.sd15.push(m);
    } else if (p.family === 'flux') out.image.push({ id: p.id, name: p.name, family: 'flux', files: { unet: n[0], t5: n[1], clipl: n[2], vae: n[3] }, pack: p });
    else if (p.family === 'wan') out.video.push({ id: p.id, name: p.name, family: 'wan', caps: ['t2v'], files: { unet: n[0], te: n[1], vae: n[2] }, pack: p });
    else if (p.family === 'wanfun') out.video.push({ id: p.id, name: p.name, family: 'wanfun', caps: ['i2v'], files: { unet: n[0], clipvision: n[1], te: n[2], vae: n[3] }, pack: p });
    else if (p.family === 'ltx') out.video.push({ id: p.id, name: p.name, family: 'ltx', caps: ['t2v', 'i2v'], files: { ckpt: n[0], te: n[1] }, pack: p });
    else if (p.family === 'animatediff') out.video.push({ id: p.id, name: p.name, family: 'animatediff', caps: ['t2v'], files: { motion: n[0] }, pack: p, needsBase: true });
    else if (p.family === 'upscale') out.upscale.push({ id: p.id, name: p.name, file: n[0] });
  }
  for (const c of info.custom) {
    const basePack = P(c.family === 'flux' ? 'flux_schnell' : c.family);
    if (c.family === 'flux') {
      if (!inst('flux_schnell')) continue;
      const n = P('flux_schnell').files.map(f => f.name);
      out.image.push({ id: 'c:' + c.file, name: c.name + ' (خاص)', family: 'flux', files: { unet: c.file, t5: n[1], clipl: n[2], vae: n[3] }, pack: basePack });
    } else {
      const m = { id: 'c:' + c.file, name: c.name + ' (خاص)', family: c.family, files: { ckpt: c.file }, pack: basePack };
      out.image.push(m); if (c.family === 'sd15') out.sd15.push(m);
    }
  }
  return out;
}

function fillSelect(sel, items, keep, emptyText) {
  const cur = keep ?? sel.value;
  sel.innerHTML = items.length ? items.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('') : `<option value="">${esc(emptyText)}</option>`;
  if (items.some(m => m.id === cur)) sel.value = cur;
}

function refreshSelectors() {
  const u = usable();
  const editModels = u.image;
  fillSelect($('#imgModel'), u.image, null, '— نزّل نموذج صور من مدير النماذج —');
  fillSelect($('#editModel'), editModels, null, '— نزّل نموذج صور أولاً —');
  fillSelect($('#upModel'), u.upscale.concat((S.models?.upscaleCustom || [])), null, '— نزّل Real-ESRGAN —');
  const caps = S.vid.tab;
  fillSelect($('#vidModel'), u.video.filter(m => m.caps.includes(caps)), null, caps === 'i2v' ? '— نزّل Wan Fun InP أو LTX —' : '— نزّل نموذج فيديو —');
  fillSelect($('#vidBase'), u.sd15, null, '— نزّل SD 1.5 أو DreamShaper —');
  noteFor($('#imgModel'), $('#imgModelNote'), u.image);
  noteFor($('#vidModel'), $('#vidModelNote'), u.video);
  const vm = u.video.find(m => m.id === $('#vidModel').value);
  $('#vidBaseWrap').hidden = !(vm && vm.needsBase);
  updateVidEta();
  // قائمة LoRA
  $$('#imgLoras select').forEach(s => { const v = s.value; s.innerHTML = S.models.loras.map(l => `<option>${esc(l)}</option>`).join(''); s.value = v; });
}
function noteFor(sel, note, list) {
  const m = list.find(x => x.id === sel.value);
  if (!m || !m.pack) { note.textContent = ''; note.className = 'model-note'; return; }
  const r = m.pack.rating;
  note.className = 'model-note ' + (r.level === 'slow' ? 'slow' : r.level === 'blocked' ? 'bad' : '');
  note.textContent = (r.level === 'ok' ? '✓ مناسب لحاسبتك — ' : r.level === 'slow' ? '⚠ ' + r.reason + ' — ' : '⛔ ' + r.reason + ' — ') + m.pack.speed;
}
['imgModel', 'vidModel'].forEach(id => $('#' + id).addEventListener('change', refreshSelectors));

async function gateModel(m) {
  if (!m) { toast('اختار نموذج أولاً — إذا ماكو، نزّله من مدير النماذج', 'warn'); go('models'); return false; }
  const r = m.pack ? m.pack.rating : { level: 'ok' };
  if (r.level === 'blocked') {
    await confirmBox('هذا النموذج أكبر من قدرة حاسبتك', r.reason + '. اختار نموذج أخف من القائمة.', { okText: 'فهمت', cancelText: '' });
    return false;
  }
  if (r.level === 'slow' && S.settings.confirmSlow && !S.slowOk?.[m.pack.id]) {
    const c = await confirmBox('تنبيه: راح يكون بطيء', `${r.reason}.\nالوقت المتوقع: ${m.pack.speed}.\nتكمل؟`, { okText: 'كمل', again: true });
    if (!c) return false;
    S.slowOk = { ...(S.slowOk || {}), [m.pack.id]: true };
    if (c.again) { S.settings = await api.setSettings({ confirmSlow: false }); }
  }
  return true;
}

async function refreshModels() {
  S.models = await api.models();
  renderModels();
  refreshSelectors();
}

function renderModels() {
  const hw = S.hw, info = S.models;
  const gpu = hw.gpu ? hw.gpu.name : 'غير معروف';
  const okCount = info.packs.filter(p => p.rating.level === 'ok').length, slowCount = info.packs.filter(p => p.rating.level === 'slow').length;
  $('#hwCard').innerHTML = `
    <div><div class="k">كارت الشاشة</div><div class="v" dir="ltr">${esc(gpu)}</div></div>
    <div><div class="k">ذاكرة الكارت</div><div class="v">${hw.gpu ? hw.gpu.vramGB + ' GB' : '—'}</div></div>
    <div><div class="k">الرام</div><div class="v">${hw.ramGB} GB</div></div>
    <div><div class="k">CUDA</div><div class="v">${hw.cudaVersion || '—'}</div></div>
    <div class="rec">${hw.gpu && hw.gpu.nvidia
      ? `حاسبتك تشغّل <b>${okCount + slowCount}</b> من ${info.packs.length} نماذج. ${slowCount ? `<b>${slowCount}</b> منها تشتغل بوضع الذاكرة المنخفضة (أبطأ). ` : ''}النماذج المعلّمة <span class="tg rec">موصى به</span> أحسن اختيار لكارتك.`
      : 'ما لگيت كارت NVIDIA — الصور تشتغل على المعالج (بطيء جداً) والفيديو غير متاح.'}</div>`;
  const card = p => {
    const st = p.status, dl = S.dl[p.id], r = p.rating;
    const rt = r.level === 'ok' ? '<span class="tg ok">يشتغل زين</span>' : r.level === 'slow' ? '<span class="tg slow">بطيء على كارتك</span>' : '<span class="tg bad">أكبر من قدرة حاسبتك</span>';
    const lic = p.commercial === 'yes' ? '<span class="tg ok">تجاري مسموح</span>' : p.commercial === 'conditional' ? '<span class="tg slow">تجاري مشروط</span>' : '<span class="tg bad">غير تجاري</span>';
    let act;
    if (st.downloading || dl) {
      const pct = dl && dl.total ? dl.received / dl.total * 100 : 0;
      act = `<div style="flex:1"><div class="bar"><i style="width:${pct}%"></i></div>
        <div class="dl"><span>${dl ? fmtSize(dl.received) + ' / ' + fmtSize(dl.total) : 'يبدأ…'}</span><span>${dl && dl.speed ? fmtSize(dl.speed) + '/ث' : ''}</span></div></div>
        <button class="btn sm danger" data-cancel="${p.id}">إيقاف</button>`;
    } else if (st.installed) act = `<button class="btn ghost" disabled>✓ منزّل</button><button class="btn sm danger" data-del="${p.id}">حذف</button>`;
    else act = `<button class="btn primary" data-dl="${p.id}" ${r.level === 'blocked' ? 'disabled' : ''}>${st.partial ? 'استئناف التنزيل' : 'تنزيل'} · ${fmtSize(st.size)}</button>`;
    return `<div class="mc glass" data-pack="${p.id}">
      <div class="top"><h3>${esc(p.name)}</h3>${p.recommended && r.level !== 'blocked' ? '<span class="tg rec">موصى به</span>' : ''}</div>
      <div class="tags">${rt}${lic}<span class="tg">${esc(p.license)}</span></div>
      <p>${esc(p.desc)}</p>
      <div class="facts"><span>الحجم</span><b>${fmtSize(st.totalSize)}</b><span>السرعة على حاسبتك</span><b>${esc(p.speed)}</b>${r.reason ? `<span>ملاحظة</span><b>${esc(r.reason)}</b>` : ''}</div>
      ${p.commercial !== 'yes' ? `<div class="lic-warn">⚠ ${esc(p.licenseNote)}</div>` : ''}
      <div class="act">${act}</div></div>`;
  };
  $('#mImage').innerHTML = info.packs.filter(p => p.kind === 'image').map(card).join('');
  $('#mVideo').innerHTML = info.packs.filter(p => p.kind === 'video').map(card).join('');
  $('#mTool').innerHTML = info.packs.filter(p => p.kind === 'tool').map(card).join('');
  const fam = { sd15: 'SD 1.5', sdxl: 'SDXL', flux: 'FLUX' };
  const rows = info.custom.map(c => `<div class="citem"><span>${esc(c.file)}</span><div><em>${fam[c.family]}</em><button class="btn sm danger" data-rmc="${esc(c.file)}">حذف</button></div></div>`)
    .concat(info.loras.map(l => `<div class="citem"><span>${esc(l)}</span><div><em>LoRA</em><button class="btn sm danger" data-rml="${esc(l)}">حذف</button></div></div>`));
  $('#customList').innerHTML = rows.join('') || '<div class="hint">ماكو نماذج خاصة بعد. تكدر تضيف ملفات safetensors أو gguf أو LoRA من حاسبتك.</div>';
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-dl],[data-cancel],[data-del],[data-import],[data-rmc],[data-rml],[data-ext],[data-addlora]');
  if (!t) return;
  if (t.dataset.dl) { S.dl[t.dataset.dl] = { received: 0, total: 0 }; await api.download(t.dataset.dl); renderModels(); }
  else if (t.dataset.cancel) { await api.cancelDownload(t.dataset.cancel); }
  else if (t.dataset.del) {
    const p = S.models.packs.find(x => x.id === t.dataset.del);
    if (await confirmBox('حذف النموذج', `تريد تحذف ${p.name}؟ تكدر تنزله مرة ثانية بعدين.`, { okText: 'حذف', danger: true })) { S.models = await api.deleteModel(p.id); renderModels(); refreshSelectors(); }
  } else if (t.dataset.import) { const r = await api.importModel(t.dataset.import); if (r) { S.models = r; renderModels(); refreshSelectors(); toast('تمت الإضافة ✔', 'ok'); } }
  else if (t.dataset.rmc) { if (await confirmBox('حذف', 'تريد تحذف هذا النموذج من مجلد النماذج؟', { okText: 'حذف', danger: true })) { S.models = await api.removeCustom(t.dataset.rmc); renderModels(); refreshSelectors(); } }
  else if (t.dataset.rml) { if (await confirmBox('حذف', 'تريد تحذف هذا الـ LoRA؟', { okText: 'حذف', danger: true })) { S.models = await api.removeLora(t.dataset.rml); renderModels(); refreshSelectors(); } }
  else if (t.dataset.ext) api.openExternal(t.dataset.ext);
  else if (t.dataset.addlora) addLora();
});

let dlRender = 0;
api.onDl(d => { S.dl[d.id] = d; const now = Date.now(); if (now - dlRender > 400 && $('#page-models').classList.contains('active')) { dlRender = now; renderModels(); } });
api.onDlDone(async d => { delete S.dl[d.id]; await refreshModels(); const p = S.models.packs.find(x => x.id === d.id); toast(`اكتمل تنزيل ${p ? p.name : ''} ✔`, 'ok'); });
api.onDlError(async d => { delete S.dl[d.id]; await refreshModels(); toast('توقف التنزيل: ' + d.error + ' — اضغط «استئناف التنزيل» حتى يكمل من نفس النقطة', 'bad', 9000); });
api.onDlCancel(async d => { delete S.dl[d.id]; await refreshModels(); toast('تم إيقاف التنزيل — يكمل من نفس النقطة إذا رجعت نزلته', 'warn'); });
api.onBusy(b => busy(b && b.text));
$('#openModelsDir').onclick = () => api.openPath(S.settings.modelsDir);

function addLora(name, strength = 0.8) {
  if (!S.models.loras.length) { toast('ماكو LoRA — أضف ملف LoRA من مدير النماذج ← نماذجي الخاصة', 'warn'); return; }
  const row = document.createElement('div');
  row.className = 'lora-row';
  row.innerHTML = `<select class="inp">${S.models.loras.map(l => `<option>${esc(l)}</option>`).join('')}</select><input type="number" class="inp" min="-2" max="2" step="0.05" value="${strength}" title="القوة"><button type="button" title="حذف">✕</button>`;
  if (name) $('select', row).value = name;
  $('button', row).onclick = () => row.remove();
  $('#imgLoras').appendChild(row);
}
const getLoras = () => $$('#imgLoras .lora-row').map(r => ({ name: $('select', r).value, strength: parseFloat($('input', r).value) || 0.8 })).filter(l => l.name);

// ------------------------------------------------------------------ معاينة الترجمة
function trPreview(input, out) {
  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    const v = input.value.trim();
    if (!hasAr(v) || !S.settings.autoTranslate) { out.hidden = true; return; }
    t = setTimeout(async () => {
      if (S.engine.state !== 'ready') return;
      try { const r = await cf('/ibra/translate', { method: 'POST', body: JSON.stringify({ text: v }) }); out.hidden = false; out.textContent = '↳ ' + r.text; }
      catch (_) { out.hidden = false; out.textContent = '↳ (نزّل المترجم من مدير النماذج حتى تشوف الترجمة)'; }
    }, 700);
  });
}

// ------------------------------------------------------------------ تحضير الصور
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ما انفتحت الصورة')); i.src = src; });
}
function canvasBlob(c, type = 'image/png', q) { return new Promise(r => c.toBlob(r, type, q)); }
// تصغير/تكبير الصورة لقياس يناسب النموذج (مضاعفات 64)
function fitDims(w, h, area, mult = 64) {
  const s = Math.sqrt(area / (w * h));
  return [Math.max(mult, Math.round(w * s / mult) * mult), Math.max(mult, Math.round(h * s / mult) * mult)];
}
const AREA = { sd15: 512 * 640, sdxl: 1024 * 1024, flux: 896 * 896 };
async function prepImage(src, w, h) {
  const img = await loadImg(fileUrl(src));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return uploadBlob(await canvasBlob(c), 'ibra_' + uid() + '.png');
}

// ------------------------------------------------------------------ توليد صور
chipsInit($('#imgRatio'), WF.RATIO_LABELS, 'square');
chipsInit($('#imgStyles'), WF.STYLES, 'none');
$('#imgStyles').classList.add('styles');
segInit($('#imgQuality'));
$$('.stepper button').forEach(b => b.onclick = () => { const i = $('input', b.parentElement); i.value = Math.min(8, Math.max(1, (+i.value || 1) + +b.dataset.d)); });
trPreview($('#imgPrompt'), $('#imgTr'));

$('#imgGo').onclick = async () => {
  const u = usable(); const m = u.image.find(x => x.id === $('#imgModel').value);
  const prompt = $('#imgPrompt').value.trim();
  if (!prompt) { toast('اكتب وصف للصورة', 'warn'); $('#imgPrompt').focus(); return; }
  if (!await gateModel(m)) return;
  const p = {
    prompt, negative: $('#imgNeg').value.trim(), ratio: segVal($('#imgRatio')), quality: segVal($('#imgQuality')), style: segVal($('#imgStyles')),
    count: Math.min(8, Math.max(1, +$('#imgCount').value || 1)), seed: $('#imgSeed').value === '' ? -1 : +$('#imgSeed').value,
    steps: $('#imgSteps').value ? +$('#imgSteps').value : undefined, loras: getLoras()
  };
  enqueue({ kind: 'txt2img', title: prompt, modelId: m.id, params: p, section: 'image' });
};

// ------------------------------------------------------------------ تعديل الصور
const editCanvas = $('#editCanvas'), maskCanvas = $('#maskCanvas');
$('#editTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  $$('#editTabs button').forEach(x => x.classList.toggle('on', x === b));
  S.edit.tab = b.dataset.t; updateEditUI();
});
function updateEditUI() {
  const t = S.edit.tab;
  $$('#editForm [data-show]').forEach(el => el.hidden = !el.dataset.show.split(' ').includes(t));
  maskCanvas.hidden = t !== 'inpaint';
  $('#canvasWrap').classList.toggle('outpaint', t === 'outpaint');
  $('#editGo').textContent = { img2img: 'تحويل الصورة', inpaint: 'إعادة رسم المنطقة', outpaint: 'توسيع الصورة', removebg: 'إزالة الخلفية', upscale: 'تكبير الدقة' }[t];
}
chipsInit($('#editStyles'), WF.STYLES, 'none'); $('#editStyles').classList.add('styles');
$('#editStrength').oninput = e => $('#strengthVal').textContent = e.target.value + '%';
$('#brush').oninput = e => $('#brushVal').textContent = e.target.value;
segInit($('#brushMode'), v => { if (v === 'clear') { maskCanvas.getContext('2d').clearRect(0, 0, maskCanvas.width, maskCanvas.height); segSet($('#brushMode'), 'paint'); S.edit.mode = 'paint'; } else S.edit.mode = v; });
segInit($('#upFactor'));
$('#padPresets').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const [t, bo, r, l] = b.dataset.p.split(',').map(Number); $('#padTop').value = t; $('#padBottom').value = bo; $('#padRight').value = r; $('#padLeft').value = l; });
trPreview($('#editPrompt'), $('#editTr'));

async function setEditImage(path) {
  try {
    const img = await loadImg(fileUrl(path));
    S.edit.src = path; S.edit.img = img;
    editCanvas.width = maskCanvas.width = img.naturalWidth; editCanvas.height = maskCanvas.height = img.naturalHeight;
    editCanvas.getContext('2d').drawImage(img, 0, 0);
    maskCanvas.getContext('2d').clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    $('#canvasWrap').hidden = false; $('#editEmpty').hidden = true;
  } catch (e) { toast(e.message, 'bad'); }
}
$('#editPick').onclick = async () => { const p = await api.openImage(); if (p) setEditImage(p); };
$('#editFromGallery').onclick = () => pickFromGallery('image', g => setEditImage(g.file));
// رسم القناع
(() => {
  let drawing = false, last = null;
  const pos = e => { const r = maskCanvas.getBoundingClientRect(); return [(e.clientX - r.left) * maskCanvas.width / r.width, (e.clientY - r.top) * maskCanvas.height / r.height]; };
  const line = (a, b) => {
    const ctx = maskCanvas.getContext('2d');
    const scale = maskCanvas.width / maskCanvas.getBoundingClientRect().width;
    ctx.globalCompositeOperation = S.edit.mode === 'erase' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#ff2d75'; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = +$('#brush').value * scale;
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  };
  maskCanvas.addEventListener('pointerdown', e => { drawing = true; maskCanvas.setPointerCapture(e.pointerId); last = pos(e); line(last, last); });
  maskCanvas.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); line(last, p); last = p; });
  window.addEventListener('pointerup', () => drawing = false);
})();
function maskHasPaint() {
  const d = maskCanvas.getContext('2d').getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  for (let i = 3; i < d.length; i += 64) if (d[i] > 10) return true;
  return false;
}

$('#editGo').onclick = async () => {
  const t = S.edit.tab;
  if (!S.edit.src) { toast('اختار صورة أولاً', 'warn'); return; }
  const u = usable();
  if (t === 'removebg') {
    const pk = S.models.packs.find(p => p.id === 'rembg');
    if (!pk.status.installed) { toast('نزّل نموذج «إزالة الخلفية» من مدير النماذج', 'warn'); go('models'); return; }
    return enqueue({ kind: 'removebg', title: 'إزالة الخلفية', params: { src: S.edit.src }, section: 'edit' });
  }
  if (t === 'upscale') {
    const um = $('#upModel').value;
    const m = u.upscale.concat(S.models.upscaleCustom || []).find(x => x.id === um);
    if (!m) { toast('نزّل Real-ESRGAN من مدير النماذج', 'warn'); go('models'); return; }
    return enqueue({ kind: 'upscale', title: 'تكبير الدقة ' + segVal($('#upFactor')) + '×', params: { src: S.edit.src, upscaleModel: m.file, factor: +segVal($('#upFactor')) }, section: 'edit' });
  }
  const m = u.image.find(x => x.id === $('#editModel').value);
  if (!await gateModel(m)) return;
  const prompt = $('#editPrompt').value.trim();
  if (t !== 'img2img' && !prompt) { toast('اكتب وصف للشي اللي تريده يترسم', 'warn'); return; }
  const p = { src: S.edit.src, prompt: prompt || 'high quality, detailed', quality: 'medium', style: t === 'img2img' ? segVal($('#editStyles')) : 'none' };
  if (t === 'img2img') p.strength = +$('#editStrength').value / 100;
  if (t === 'inpaint') {
    if (!maskHasPaint()) { toast('ارسم فوق المنطقة اللي تريد تغيرها', 'warn'); return; }
    // القناع: أبيض = المنطقة المطلوبة
    const c = document.createElement('canvas'); c.width = maskCanvas.width; c.height = maskCanvas.height;
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.filter = 'brightness(0) invert(1)'; x.drawImage(maskCanvas, 0, 0);
    p.maskData = c.toDataURL('image/png');
  }
  if (t === 'outpaint') {
    p.pad = { top: +$('#padTop').value || 0, bottom: +$('#padBottom').value || 0, left: +$('#padLeft').value || 0, right: +$('#padRight').value || 0 };
    if (!p.pad.top && !p.pad.bottom && !p.pad.left && !p.pad.right) { toast('حدد مقدار التوسيع', 'warn'); return; }
  }
  enqueue({ kind: t, title: ({ img2img: 'صورة ← صورة', inpaint: 'إعادة رسم', outpaint: 'توسيع' })[t] + ': ' + p.prompt, modelId: m.id, params: p, section: 'edit' });
};

// ------------------------------------------------------------------ فيديو
$('#vidTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  $$('#vidTabs button').forEach(x => x.classList.toggle('on', x === b));
  S.vid.tab = b.dataset.t;
  $$('#vidForm [data-vshow]').forEach(el => el.hidden = el.dataset.vshow !== S.vid.tab);
  refreshSelectors();
});
chipsInit($('#vidMotion'), Object.fromEntries(Object.entries(WF.MOTIONS).map(([k, v]) => [k, v.label])), 'none');
chipsInit($('#vidRatio'), WF.RATIO_LABELS, 'wide', updateVidEta);
segInit($('#vidSpeed')); segInit($('#vidQuality'), updateVidEta);
$('#vidDur').oninput = e => { $('#durVal').textContent = e.target.value + ' ثواني'; updateVidEta(); };
trPreview($('#vidPrompt'), $('#vidTr'));
function updateVidEta() {
  const m = usable().video.find(x => x.id === $('#vidModel').value);
  if (!m) { $('#vidEta').textContent = ''; return; }
  const per = { wan: 200, wanfun: 240, ltx: 45, animatediff: 40 }[m.family];     // ثانية تقريبية لكل ثانية فيديو على 4GB
  const q = { fast: .65, medium: 1, high: 1.4 }[segVal($('#vidQuality'))] || 1;
  const sec = +$('#vidDur').value;
  $('#vidEta').textContent = `⏱ الوقت المتوقع على حاسبتك تقريباً: ${fmtTime(per * sec * q)} — تكدر تستخدم البرنامج عادي وهو يشتغل.`;
}
async function setVidImage(path) {
  S.vid.src = path;
  $('#vidThumb').hidden = false; $('#vidThumb').innerHTML = `<img src="${fileUrl(path)}">`;
}
$('#vidPick').onclick = async () => { const p = await api.openImage(); if (p) setVidImage(p); };
$('#vidFromGallery').onclick = () => pickFromGallery('image', g => setVidImage(g.file));

$('#vidGo').onclick = async () => {
  const u = usable(); const m = u.video.find(x => x.id === $('#vidModel').value);
  const prompt = $('#vidPrompt').value.trim();
  if (!await gateModel(m)) return;
  if (S.vid.tab === 'i2v' && !S.vid.src) { toast('اختار صورة حتى تتحرك', 'warn'); return; }
  if (!prompt && S.vid.tab === 't2v') { toast('اكتب وصف للفيديو', 'warn'); return; }
  let baseId = null;
  if (m.needsBase) { baseId = $('#vidBase').value; if (!baseId) { toast('AnimateDiff يحتاج SD 1.5 أو DreamShaper منزّل', 'warn'); go('models'); return; } }
  const p = { prompt: prompt || 'natural motion, high quality', negative: $('#vidNeg').value.trim(), motion: segVal($('#vidMotion')),
    seconds: +$('#vidDur').value, ratio: segVal($('#vidRatio')), speed: segVal($('#vidSpeed')), quality: segVal($('#vidQuality')),
    seed: $('#vidSeed').value === '' ? -1 : +$('#vidSeed').value, src: S.vid.tab === 'i2v' ? S.vid.src : null, baseId };
  enqueue({ kind: 'video', title: (S.vid.tab === 'i2v' ? 'تحريك صورة: ' : 'فيديو: ') + p.prompt, modelId: m.id, params: p, section: 'video' });
};

// ------------------------------------------------------------------ قائمة الانتظار
function enqueue(job) {
  job = { id: uid(), status: 'pending', progress: 0, created: Date.now(), results: [], attempts: 0, ...job };
  S.queue.push(job);
  renderQueue(); renderLive();
  toast(S.running ? 'انضاف لقائمة الانتظار ✔' : 'بدأ التوليد…', 'ok', 2500);
  processQueue();
  return job;
}

let processing = false;
async function processQueue() {
  if (processing) return;
  processing = true;
  try {
    while (true) {
      if (S.engine.state !== 'ready') break;
      const job = S.queue.find(j => j.status === 'pending');
      if (!job) break;
      S.running = job; job.status = 'running'; job.started = Date.now(); job.text = 'تحضير…';
      renderQueue(); renderLive();
      try {
        await runJob(job);
        job.status = 'done'; job.progress = 1; job.text = 'اكتمل'; job.finished = Date.now();
        if (job.results.length) toast(`اكتمل: ${job.title.slice(0, 50)} ✔`, 'ok');
      } catch (e) {
        if (job.status === 'cancelled' || e.interrupted) { job.status = 'cancelled'; job.text = 'تم الإيقاف'; }
        else { job.status = 'error'; job.error = friendlyError(e); toast('فشل: ' + job.error, 'bad', 9000); }
      }
      S.running = null;
      renderQueue(); renderLive(); renderSectionResults(job.section);
    }
  } finally { processing = false; }
}

function isOOM(e) { return /out of memory|OutOfMemory|CUDA error: out of memory|Allocation on device|not enough memory|DefaultCPUAllocator|cudaMalloc/i.test((e.message || '') + ' ' + (e.type || '')); }
function friendlyError(e) {
  const m = e.message || String(e);
  if (isOOM(e)) return 'الذاكرة ما كفت حتى بأخف إعدادات — جرب قياس أصغر أو مدة أقصر أو نموذج أخف.';
  if (/ckpt_name|unet_name|not in list|value_not_in_list/i.test(m)) return 'ملف النموذج ناقص — نزّله مرة ثانية من مدير النماذج.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'المحرك ما يستجيب — جرب «إعادة تشغيل المحرك» من الإعدادات.';
  return m.slice(0, 400);
}

// تنفيذ طلب واحد على المحرك وانتظار النتيجة
function runPrompt(job, graph, runIdx, runs) {
  return new Promise(async (resolve, reject) => {
    let pid;
    try {
      const r = await cf('/prompt', { method: 'POST', body: JSON.stringify({ prompt: graph, client_id: S.clientId }) });
      pid = r.prompt_id;
    } catch (e) {
      const ne = e.body && (e.body.node_errors || e.body.error);
      return reject(new Error((e.body?.error?.message || e.message) + (ne ? ' ' + JSON.stringify(ne).slice(0, 300) : '')));
    }
    job.promptId = pid;
    let t0 = Date.now(), lastV = 0, lastT = Date.now(), rate = 0;
    const nodeTxt = n => /unet|ckpt|^te$|clip|vae|^cv$|um|lora/.test(n) ? 'تحميل النموذج للذاكرة…' : /dec/.test(n) ? 'فك التشفير…' : /save/.test(n) ? 'حفظ النتيجة…' : /ks/.test(n) ? 'توليد…' : 'معالجة…';
    const tick = setInterval(async () => {       // احتياط إذا انقطع الـ WebSocket
      try { const h = await cf('/history/' + pid); if (h[pid]) { const st = h[pid].status || {}; if (st.status_str === 'error') { const msg = (st.messages || []).find(x => x[0] === 'execution_error'); w.reject(Object.assign(new Error(msg ? msg[1].exception_message : 'خطأ'), { type: msg && msg[1].exception_type })); } else w.resolve(); } } catch (_) { }
    }, 5000);
    const finish = () => { clearInterval(tick); S.wsWaiters.delete(pid); };
    const w = {
      onProgress(v, max) {
        const now = Date.now();
        if (v > lastV) { const inst = (v - lastV) / ((now - lastT) / 1000); rate = rate ? rate * .7 + inst * .3 : inst; lastV = v; lastT = now; }
        const frac = v / max;
        job.progress = (runIdx + frac) / runs;
        job.text = `توليد… خطوة ${v}/${max}`;
        const remainSteps = (max - v) + (runs - runIdx - 1) * max;
        job.eta = rate ? remainSteps / rate + 5 : null;
        renderLiveLite(job);
      },
      onNode(n) { job.text = nodeTxt(n); if (/^ks/.test(n)) { lastV = 0; lastT = Date.now(); } renderLiveLite(job); },
      resolve: async () => {
        finish();
        try { const h = await cf('/history/' + pid); resolve(h[pid] ? h[pid].outputs : {}); } catch (e) { reject(e); }
      },
      reject: e => { finish(); reject(e); }
    };
    S.wsWaiters.set(pid, w);
  });
}

function collectOutputs(outputs) {
  const files = [];
  for (const node of Object.values(outputs || {})) {
    for (const key of ['images', 'gifs', 'videos']) {
      for (const f of node[key] || []) {
        if (f.type && f.type !== 'output') continue;
        const sep = S.settings.outputDir.includes('\\') ? '\\' : '/';
        const full = f.fullpath || [S.settings.outputDir, f.subfolder, f.filename].filter(Boolean).join(sep).replace(/[\\/]/g, sep);
        const isVid = /\.(mp4|webm|mov|mkv|gif)$/i.test(f.filename);
        if (!files.some(x => x.file === full)) files.push({ file: full, type: isVid ? 'video' : 'image' });
      }
    }
  }
  return files;
}

async function freeMem() { try { await cf('/free', { method: 'POST', body: JSON.stringify({ unload_models: true, free_memory: true }) }); } catch (_) { } }
async function waitEngine(ms = 240000) { const t = Date.now(); while (Date.now() - t < ms) { if (S.engine.state === 'ready') return true; if (S.engine.state === 'error') return false; await sleep(800); } return false; }

const roundTo = (v, m) => Math.max(m, Math.round(v / m) * m);

async function runJob(job) {
  const p = job.params;
  // الترجمة
  if (p.prompt && !p.promptEn && !['join', 'removebg', 'upscale'].includes(job.kind)) { job.text = 'ترجمة الوصف…'; renderLiveLite(job); p.promptEn = await translate(p.prompt); }
  if (job.kind === 'join') return runJoin(job);
  if (job.kind === 'extend') return runExtend(job);

  let scale = 1;
  for (;;) {
    try {
      const results = [];
      const runs = job.kind === 'txt2img' ? p.count : 1;
      for (let i = 0; i < runs; i++) {
        if (job.status === 'cancelled') throw Object.assign(new Error('cancel'), { interrupted: true });
        const { graph, meta } = await buildGraph(job, scale, i);
        const out = await runPrompt(job, graph, i, runs);
        const files = collectOutputs(out);
        if (!files.length) throw new Error('المحرك ما رجّع نتيجة');
        const items = files.map(f => ({ id: uid(), type: f.type, file: f.file, prompt: p.prompt, promptEn: p.promptEn, kind: job.kind,
          modelId: job.modelId || null, modelName: modelName(job.modelId), params: stripParams(p), meta, created: Date.now(), fav: false }));
        await api.galleryAdd(items);
        S.gallery.unshift(...items);
        job.results.push(...items);
        results.push(...items);
        renderSectionResults(job.section);
      }
      if (scale < 1) toast('اشتغل بإعدادات أخف لأن ذاكرة الكارت امتلأت ✔', 'warn', 6000);
      return results;
    } catch (e) {
      if (!isOOM(e) || job.status === 'cancelled') throw e;
      job.attempts++;
      if (job.attempts === 1) {
        job.text = 'الذاكرة امتلأت — إعادة المحاولة بقياس أصغر…'; renderLiveLite(job);
        await freeMem(); scale = 0.75;
      } else if (job.attempts === 2 && S.engine.mode !== 'novram') {
        job.text = 'إعادة تشغيل المحرك بأخف وضع للذاكرة…'; renderLiveLite(job);
        S.engine.state = 'starting';
        await api.engineRestart('novram');
        if (!await waitEngine()) throw e;
        connectWs(); scale = 0.6;
      } else if (job.attempts <= 3) {
        await freeMem(); scale = 0.5;
      } else throw e;
    }
  }
}

function modelName(id) { if (!id) return ''; const u = usable(); const m = [...u.image, ...u.video].find(x => x.id === id); return m ? m.name : id; }
function stripParams(p) { const o = { ...p }; delete o.maskData; return o; }

async function buildGraph(job, scale, runIdx) {
  const p = { ...job.params };
  const u = usable();
  if (p.seed !== undefined && p.seed >= 0) p.seed = p.seed + runIdx;
  const findImg = () => { const m = u.image.find(x => x.id === job.modelId); if (!m) throw new Error('النموذج مو منزّل'); return m; };
  switch (job.kind) {
    case 'txt2img': {
      const m = findImg();
      const qs = { sd15: { fast: 512, medium: 512, high: 640 }, sdxl: { fast: 768, medium: 896, high: 1024 }, flux: { fast: 640, medium: 768, high: 1024 } }[m.family][p.quality];
      const mult = m.family === 'sd15' ? 8 : 16;
      let [w, h] = WF.dims(p.ratio, qs, mult);
      if (scale < 1) { w = roundTo(w * scale, 64); h = roundTo(h * scale, 64); }
      return WF.txt2img({ ...p, width: w, height: h }, m);
    }
    case 'img2img': case 'inpaint': case 'outpaint': {
      const m = findImg();
      const img = await loadImg(fileUrl(p.src));
      let [w, h] = fitDims(img.naturalWidth, img.naturalHeight, AREA[m.family] * scale * scale);
      job.text = 'رفع الصورة للمحرك…'; renderLiveLite(job);
      const name = await prepImage(p.src, w, h);
      const q = { ...p, image: name };
      if (job.kind === 'inpaint') {
        const mi = await loadImg(p.maskData);
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(mi, 0, 0, w, h);
        q.mask = await uploadBlob(await canvasBlob(c), 'ibra_mask_' + uid() + '.png');
      }
      if (job.kind === 'outpaint') {
        const k = w / img.naturalWidth;
        const r8 = v => roundTo(v * k, 8) * (v > 0 ? 1 : 0);
        q.outpaint = { top: r8(p.pad.top), bottom: r8(p.pad.bottom), left: r8(p.pad.left), right: r8(p.pad.right) };
        return WF.inpaint(q, m);
      }
      return job.kind === 'img2img' ? WF.img2img(q, m) : WF.inpaint(q, m);
    }
    case 'removebg': {
      const img = await loadImg(fileUrl(p.src));
      const [w, h] = limit(img.naturalWidth, img.naturalHeight, 2048 * scale);
      return WF.removeBg({ image: await prepImage(p.src, w, h) });
    }
    case 'upscale': {
      const img = await loadImg(fileUrl(p.src));
      const [w, h] = limit(img.naturalWidth, img.naturalHeight, (p.factor === 4 ? 1024 : 1536) * scale);
      return WF.upscale({ ...p, image: await prepImage(p.src, w, h) });
    }
    case 'video': {
      const m = u.video.find(x => x.id === job.modelId);
      if (!m) throw new Error('نموذج الفيديو مو منزّل');
      const mm = { ...m, files: { ...m.files } };
      if (m.needsBase) { const b = u.sd15.find(x => x.id === p.baseId) || u.sd15[0]; if (!b) throw new Error('AnimateDiff يحتاج SD 1.5'); mm.files.ckpt = b.files.ckpt; }
      const mult = m.family === 'ltx' ? 32 : 16;
      let [w, h] = WF.VIDEO_RES[m.family][p.ratio];
      let frames;
      if (scale < 1) { w = roundTo(w * scale, mult); h = roundTo(h * scale, mult); if (scale <= 0.6) frames = WF.frameCount(m.family, Math.max(1.5, p.seconds * 0.7)); }
      const q = { ...p, width: w, height: h, frames };
      if (p.src) {
        const img = await loadImg(fileUrl(p.src));
        // نقص الصورة على قياس الفيديو (تعبئة بدون تمطيط)
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
        c.getContext('2d').drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        job.text = 'رفع الصورة للمحرك…'; renderLiveLite(job);
        q.image = await uploadBlob(await canvasBlob(c), 'ibra_v_' + uid() + '.png');
      } else q.image = null;
      return WF.video(q, mm);
    }
  }
  throw new Error('نوع طلب غير معروف');
}
function limit(w, h, max) { const s = Math.min(1, max / Math.max(w, h)); return [Math.round(w * s), Math.round(h * s)]; }

// تطويل فيديو: آخر لقطة ← صورة إلى فيديو ← وصل
async function runExtend(job) {
  const p = job.params;
  const u = usable();
  const m = u.video.find(x => x.caps.includes('i2v') && x.id === p.modelId) || u.video.find(x => x.caps.includes('i2v'));
  if (!m) throw new Error('التطويل يحتاج نموذج «صورة ← فيديو» (Wan Fun InP أو LTX) — نزّله من مدير النماذج');
  job.text = 'استخراج آخر لقطة…'; renderLiveLite(job);
  const lf = await cf('/ibra/lastframe', { method: 'POST', body: JSON.stringify({ path: p.video }) });
  const vid = await loadImg(base() + '/view?filename=' + encodeURIComponent(lf.name) + '&type=input');
  const ratio = guessRatio(vid.naturalWidth, vid.naturalHeight);
  let [w, h] = WF.VIDEO_RES[m.family][ratio];
  const q = { ...p, image: lf.name, width: w, height: h, ratio, motion: p.motion || 'gentle', seconds: p.seconds || 3, quality: p.quality || 'medium' };
  let out;
  for (let attempt = 0; ; attempt++) {
    try { out = await runPrompt(job, WF.video(q, m).graph, 0, 1); break; }
    catch (e) {
      if (!isOOM(e) || attempt >= 1) throw e;
      job.text = 'الذاكرة امتلأت — إعادة بقياس أصغر…'; await freeMem();
      q.width = roundTo(w * .75, 32); q.height = roundTo(h * .75, 32);
    }
  }
  const files = collectOutputs(out);
  if (!files.length) throw new Error('ما طلع مقطع جديد');
  job.text = 'وصل المقطعين…'; renderLiveLite(job);
  const j = await cf('/ibra/concat', { method: 'POST', body: JSON.stringify({ paths: [p.video, files[0].file] }) });
  const item = { id: uid(), type: 'video', file: j.path, prompt: p.prompt, promptEn: p.promptEn, kind: 'extend', modelId: m.id, modelName: m.name,
    params: stripParams(p), meta: { note: 'فيديو مطوّل' }, created: Date.now(), fav: false };
  const part = { id: uid(), type: 'video', file: files[0].file, prompt: p.prompt, promptEn: p.promptEn, kind: 'video', modelId: m.id, modelName: m.name, params: stripParams(p), meta: { note: 'الجزء الجديد' }, created: Date.now(), fav: false };
  await api.galleryAdd([item, part]); S.gallery.unshift(item, part); job.results.push(item);
}
function guessRatio(w, h) { const r = w / h; return r > 1.4 ? 'wide' : r < 0.7 ? 'story' : r < 0.9 ? 'post' : 'square'; }

async function runJoin(job) {
  job.text = 'وصل المقاطع…'; job.progress = 0.3; renderLiveLite(job);
  const j = await cf('/ibra/concat', { method: 'POST', body: JSON.stringify({ paths: job.params.paths }) });
  const item = { id: uid(), type: 'video', file: j.path, prompt: job.params.prompt || 'مقاطع موصولة', kind: 'join', params: {}, meta: { note: `${job.params.paths.length} مقاطع موصولة` }, created: Date.now(), fav: false };
  await api.galleryAdd([item]); S.gallery.unshift(item); job.results.push(item);
}

function cancelJob(id) {
  const j = S.queue.find(x => x.id === id); if (!j) return;
  if (j.status === 'running') { j.status = 'cancelled'; cf('/interrupt', { method: 'POST', body: '{}' }).catch(() => { }); }
  else if (j.status === 'pending') j.status = 'cancelled';
  renderQueue(); renderLive();
}
$('#qStopAll').onclick = () => { S.queue.filter(j => j.status === 'pending' || j.status === 'running').forEach(j => cancelJob(j.id)); toast('تم إيقاف كل الطلبات', 'warn'); };
$('#qClear').onclick = () => { S.queue = S.queue.filter(j => j.status === 'pending' || j.status === 'running'); renderQueue(); };

const KIND_ICON = {
  txt2img: '<svg viewBox="0 0 24 24"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>'
};
const ST_TXT = { pending: 'بالانتظار', running: 'يشتغل', done: 'اكتمل', error: 'فشل', cancelled: 'متوقف' };
function renderQueue() {
  const active = S.queue.filter(j => j.status === 'pending' || j.status === 'running').length;
  $('#qBadge').hidden = !active; $('#qBadge').textContent = active;
  $('#qEmpty').hidden = S.queue.length > 0;
  // تقدير وقت الطلبات المنتظرة
  $('#qList').innerHTML = S.queue.slice().reverse().map(j => {
    const thumb = j.results[0] && j.results[0].type === 'image' ? `<img src="${fileUrl(j.results[0].file)}">` : (KIND_ICON[j.kind] || (j.kind === 'extend' || j.kind === 'join' ? KIND_ICON.video : KIND_ICON.edit));
    const pct = Math.round((j.progress || 0) * 100);
    return `<div class="qi glass" data-q="${j.id}">
      <div class="qic">${thumb}</div>
      <div><h4>${esc(j.title.slice(0, 90))}</h4>
        <div class="meta"><span class="st ${j.status}">${ST_TXT[j.status]}</span>${j.modelId ? `<span>${esc(modelName(j.modelId))}</span>` : ''}
          ${j.status === 'running' ? `<span data-qt>${esc(j.text || '')}</span><span data-qe>${j.eta ? 'متبقي ' + fmtTime(j.eta) : ''}</span>` : ''}
          ${j.status === 'done' ? `<span>${j.results.length} نتيجة · ${fmtTime(((j.finished || Date.now()) - j.started) / 1000)}</span>` : ''}</div>
        ${j.status === 'running' || j.status === 'pending' ? `<div class="bar ${j.status === 'pending' ? '' : (pct ? '' : 'ind')}"><i style="width:${pct}%"></i></div>` : ''}
        ${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}</div>
      <div>${j.status === 'running' || j.status === 'pending' ? `<button class="btn sm danger" data-qcancel="${j.id}">${j.status === 'running' ? 'إيقاف' : 'إلغاء'}</button>` :
        j.status === 'done' && j.results[0] ? `<button class="btn sm ghost" data-qopen="${j.results[0].id}">عرض</button>` :
        j.status === 'error' ? `<button class="btn sm ghost" data-qretry="${j.id}">إعادة</button>` : ''}</div></div>`;
  }).join('');
}
$('#qList').addEventListener('click', e => {
  const c = e.target.closest('[data-qcancel]'); if (c) return cancelJob(c.dataset.qcancel);
  const o = e.target.closest('[data-qopen]'); if (o) return openViewer(S.gallery.find(g => g.id === o.dataset.qopen));
  const r = e.target.closest('[data-qretry]'); if (r) { const j = S.queue.find(x => x.id === r.dataset.qretry); enqueue({ kind: j.kind, title: j.title, modelId: j.modelId, params: { ...j.params, promptEn: undefined }, section: j.section }); }
});
function renderLiveLite(job) {
  // تحديث سريع بدون إعادة بناء كاملة
  const q = $(`[data-q="${job.id}"]`);
  if (q) { const bar = $('.bar i', q); if (bar) { bar.style.width = Math.round(job.progress * 100) + '%'; bar.parentElement.classList.toggle('ind', !job.progress); } const t = $('[data-qt]', q); if (t) t.textContent = job.text || ''; const e = $('[data-qe]', q); if (e) e.textContent = job.eta ? 'متبقي ' + fmtTime(job.eta) : ''; }
  const live = $(`#live-${job.id}`);
  if (live) { $('.bar i', live).style.width = Math.round(job.progress * 100) + '%'; $('.bar', live).classList.toggle('ind', !job.progress); $('[data-lt]', live).textContent = job.text || ''; $('[data-le]', live).textContent = job.eta ? 'متبقي ' + fmtTime(job.eta) : ''; }
}

// النتائج داخل كل قسم
const SECTION_STAGE = { image: '#imgStage', edit: '#editResults', video: '#vidStage' };
const sectionResults = { image: [], edit: [], video: [] };
function renderLive() { ['image', 'edit', 'video'].forEach(renderSectionResults); }
function renderSectionResults(sec) {
  if (!sec || !SECTION_STAGE[sec]) return;
  const stage = $(SECTION_STAGE[sec]);
  const jobs = S.queue.filter(j => j.section === sec);
  const live = jobs.filter(j => j.status === 'running' || j.status === 'pending');
  const items = jobs.filter(j => j.results.length).flatMap(j => j.results).reverse().slice(0, 24);
  if (!live.length && !items.length) { if (sec !== 'edit') stage.innerHTML = `<div class="empty"><div class="empty-art ${sec === 'video' ? 'v' : ''}"></div><p>${sec === 'video' ? 'الفيديو يظهر هنا' : 'النتائج تظهر هنا'}</p></div>`; else stage.innerHTML = ''; return; }
  stage.innerHTML = live.map(j => `<div class="job-live" id="live-${j.id}"><div class="t"><span>${j.status === 'pending' ? '⏳ بالانتظار' : ''} <span data-lt>${esc(j.text || '')}</span></span><span data-le>${j.eta ? 'متبقي ' + fmtTime(j.eta) : ''}</span></div>
      <div class="bar ${j.progress ? '' : 'ind'}"><i style="width:${Math.round(j.progress * 100)}%"></i></div>
      <div class="hint">${esc(j.title.slice(0, 120))}</div></div>`).join('') +
    `<div class="results">${items.map(g => `<div class="res" data-open="${g.id}">${g.type === 'video' ? `<video src="${fileUrl(g.file)}" muted loop autoplay playsinline></video><span class="tag">فيديو</span>` : `<img src="${fileUrl(g.file)}" loading="lazy">`}</div>`).join('')}</div>`;
}
document.addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) openViewer(S.gallery.find(g => g.id === o.dataset.open)); });

// ------------------------------------------------------------------ المعرض
let galFilter = 'all', selecting = false; const selected = new Set();
segInit($('#galFilter'), v => { galFilter = v; renderGallery(); });
$('#galSearch').addEventListener('input', () => renderGallery());
function galItems() {
  const q = $('#galSearch').value.trim().toLowerCase();
  return S.gallery.filter(g => (galFilter === 'all' || (galFilter === 'fav' ? g.fav : g.type === galFilter)) &&
    (!q || (g.prompt || '').toLowerCase().includes(q) || (g.promptEn || '').toLowerCase().includes(q) || (g.modelName || '').toLowerCase().includes(q)));
}
function giHtml(g) {
  return `<div class="gi ${selected.has(g.id) ? 'sel' : ''}" data-g="${g.id}">
    ${g.type === 'video' ? `<video src="${fileUrl(g.file)}#t=0.1" muted preload="metadata"></video><span class="vb">▶ فيديو</span>` : `<img src="${fileUrl(g.file)}" loading="lazy">`}
    ${g.fav ? '<span class="fav">★</span>' : ''}<span class="chk"></span><div class="ov">${esc(g.prompt || '')}</div></div>`;
}
function renderGallery() {
  const items = galItems();
  $('#galGrid').classList.toggle('selecting', selecting);
  $('#galGrid').innerHTML = items.map(giHtml).join('');
  $('#galEmpty').hidden = items.length > 0;
  $('#selBar').hidden = !selecting; $('#selCount').textContent = selected.size + ' محدد';
}
$('#galGrid').addEventListener('click', e => {
  const el = e.target.closest('[data-g]'); if (!el) return;
  const g = S.gallery.find(x => x.id === el.dataset.g);
  if (selecting) { selected.has(g.id) ? selected.delete(g.id) : selected.add(g.id); el.classList.toggle('sel'); $('#selCount').textContent = selected.size + ' محدد'; }
  else openViewer(g);
});
$('#galGrid').addEventListener('mouseover', e => { const v = e.target.closest('.gi video'); if (v) v.play().catch(() => { }); });
$('#galGrid').addEventListener('mouseout', e => { const v = e.target.closest('.gi video'); if (v) v.pause(); });
$('#galSelect').onclick = () => { selecting = !selecting; selected.clear(); renderGallery(); };
$('#selCancel').onclick = () => { selecting = false; selected.clear(); renderGallery(); };
$('#selDelete').onclick = async () => {
  if (!selected.size) return;
  if (!await confirmBox('حذف', `تريد تحذف ${selected.size} عنصر؟ راح ينتقلون لسلة المحذوفات.`, { okText: 'حذف', danger: true })) return;
  const ids = [...selected]; await api.galleryRemove(ids);
  S.gallery = S.gallery.filter(g => !ids.includes(g.id)); selected.clear(); selecting = false; renderGallery();
};
$('#selJoin').onclick = () => {
  const vids = S.gallery.filter(g => selected.has(g.id) && g.type === 'video').reverse();     // الأقدم أولاً
  if (vids.length < 2) { toast('حدد فيديوين أو أكثر حتى أوصلهم', 'warn'); return; }
  enqueue({ kind: 'join', title: `وصل ${vids.length} مقاطع`, params: { paths: vids.map(v => v.file), prompt: vids[0].prompt }, section: 'video' });
  selecting = false; selected.clear(); renderGallery(); go('queue');
};

function pickFromGallery(type, cb) {
  const items = S.gallery.filter(g => g.type === type);
  if (!items.length) { toast('ماكو صور بالمعرض بعد', 'warn'); return; }
  $('#pickGrid').innerHTML = items.map(giHtml).join('');
  $('#pickOv').hidden = false;
  $('#pickGrid').onclick = e => { const el = e.target.closest('[data-g]'); if (!el) return; $('#pickOv').hidden = true; cb(S.gallery.find(x => x.id === el.dataset.g)); };
}
$('#pickClose').onclick = () => $('#pickOv').hidden = true;

const KIND_TXT = { txt2img: 'صورة من نص', img2img: 'صورة ← صورة', inpaint: 'إعادة رسم', outpaint: 'توسيع', removebg: 'إزالة خلفية', upscale: 'تكبير', video: 'فيديو', extend: 'فيديو مطوّل', join: 'مقاطع موصولة' };
function openViewer(g) {
  if (!g) return;
  const isV = g.type === 'video';
  $('#viewerMedia').innerHTML = isV ? `<video src="${fileUrl(g.file)}" controls autoplay loop></video>` : `<img src="${fileUrl(g.file)}">`;
  $('#viewerPrompt').textContent = g.prompt || '—';
  const rows = [['النوع', KIND_TXT[g.kind] || g.kind], ['النموذج', g.modelName || '—'], ['التاريخ', new Date(g.created).toLocaleString('ar-IQ')]];
  const m = g.meta || {}, p = g.params || {};
  if (m.width) rows.push(['القياس', `${m.width}×${m.height}`]);
  if (m.frames) rows.push(['اللقطات', `${m.frames} @ ${m.fps}fps`]);
  if (m.seed !== undefined) rows.push(['Seed', m.seed]);
  if (m.steps) rows.push(['الخطوات', m.steps]);
  if (p.style && p.style !== 'none') rows.push(['الستايل', WF.STYLES[p.style]?.label]);
  if (p.quality) rows.push(['الجودة', { fast: 'سريع', medium: 'متوسط', high: 'عالي' }[p.quality]]);
  if (m.note) rows.push(['ملاحظة', m.note]);
  if (g.promptEn && g.promptEn !== g.prompt) rows.push(['الترجمة', g.promptEn]);
  $('#viewerMeta').innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
  const A = [];
  A.push(`<button class="btn" data-va="fav">${g.fav ? '★ بالمفضلة' : '☆ مفضلة'}</button>`);
  if (['txt2img', 'video', 'img2img', 'inpaint', 'outpaint'].includes(g.kind)) A.push(`<button class="btn" data-va="regen">↻ إعادة توليد</button>`);
  if (!isV) {
    A.push(`<button class="btn" data-va="edit">✎ تعديل</button>`, `<button class="btn" data-va="animate">▶ حرّكها لفيديو</button>`);
    A.push(`<button class="btn" data-va="png">تصدير PNG</button>`, `<button class="btn" data-va="jpg">تصدير JPG</button>`);
  } else {
    A.push(`<button class="btn" data-va="extend">⟶ تطويل الفيديو</button>`, `<button class="btn" data-va="mp4">تصدير MP4</button>`, `<button class="btn" data-va="gif">تصدير GIF</button>`);
  }
  A.push(`<button class="btn ghost" data-va="folder">فتح المجلد</button>`, `<button class="btn danger" data-va="del">حذف</button>`);
  $('#viewerActions').innerHTML = A.join('');
  $('#viewerActions').onclick = e => { const b = e.target.closest('[data-va]'); if (b) viewerAction(b.dataset.va, g); };
  $('#viewerOv').hidden = false;
}
$('#viewerClose').onclick = closeViewer;
function closeViewer() { $('#viewerOv').hidden = true; $('#viewerMedia').innerHTML = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeViewer(); $('#pickOv').hidden = true; } });

async function viewerAction(a, g) {
  const baseName = 'IBRA_' + new Date(g.created).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  if (a === 'fav') { g.fav = !g.fav; await api.galleryUpdate(g.id, { fav: g.fav }); openViewer(g); renderGallery(); }
  else if (a === 'folder') api.showItem(g.file);
  else if (a === 'del') {
    if (!await confirmBox('حذف', 'تريد تحذف هذا العنصر؟', { okText: 'حذف', danger: true })) return;
    await api.galleryRemove([g.id]); S.gallery = S.gallery.filter(x => x.id !== g.id); closeViewer(); renderGallery();
  } else if (a === 'png' || a === 'jpg') {
    const dest = await api.saveAs(baseName + '.' + a, [{ name: a.toUpperCase(), extensions: [a] }]);
    if (!dest) return;
    const img = await loadImg(fileUrl(g.file));
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d');
    if (a === 'jpg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    x.drawImage(img, 0, 0);
    await api.writeDataUrl(dest, c.toDataURL(a === 'jpg' ? 'image/jpeg' : 'image/png', 0.95));
    toast('تم التصدير ✔', 'ok');
  } else if (a === 'mp4') {
    const dest = await api.saveAs(baseName + '.mp4', [{ name: 'MP4', extensions: ['mp4'] }]);
    if (dest) { await api.copyFile(g.file, dest); toast('تم التصدير ✔', 'ok'); }
  } else if (a === 'gif') {
    if (S.engine.state !== 'ready') { toast('المحرك لازم يكون شغال للتحويل', 'warn'); return; }
    const dest = await api.saveAs(baseName + '.gif', [{ name: 'GIF', extensions: ['gif'] }]);
    if (!dest) return;
    busy('تحويل إلى GIF…');
    try { await cf('/ibra/convert', { method: 'POST', body: JSON.stringify({ path: g.file, format: 'gif', out: dest }) }); toast('تم التصدير ✔', 'ok'); }
    catch (e) { toast('فشل التحويل: ' + e.message, 'bad'); } finally { busy(null); }
  } else if (a === 'edit') { closeViewer(); go('edit'); setEditImage(g.file); }
  else if (a === 'animate') { closeViewer(); go('video'); $('#vidTabs [data-t="i2v"]').click(); setVidImage(g.file); }
  else if (a === 'extend') {
    closeViewer();
    enqueue({ kind: 'extend', title: 'تطويل: ' + (g.prompt || ''), params: { video: g.file, prompt: g.prompt || 'continue the scene naturally', promptEn: g.promptEn, motion: g.params?.motion, seconds: g.params?.seconds || 3, quality: g.params?.quality, modelId: g.modelId }, section: 'video' });
    go('queue');
  } else if (a === 'regen') {
    closeViewer();
    const p = { ...(g.params || {}), seed: -1, promptEn: undefined };
    if (g.kind === 'txt2img') { p.count = 1; enqueue({ kind: 'txt2img', title: g.prompt, modelId: g.modelId, params: p, section: 'image' }); go('image'); }
    else if (g.kind === 'video') { enqueue({ kind: 'video', title: 'فيديو: ' + g.prompt, modelId: g.modelId, params: p, section: 'video' }); go('video'); }
    else if (g.kind === 'img2img' || g.kind === 'outpaint') { enqueue({ kind: g.kind, title: g.prompt, modelId: g.modelId, params: p, section: 'edit' }); go('edit'); }
    else toast('إعادة الرسم تحتاج ترسم المنطقة من جديد بقسم التعديل', 'warn');
  }
}

// ------------------------------------------------------------------ الإعدادات
segInit($('#setTheme'), async v => { S.settings = await api.setSettings({ theme: v }); applyTheme(S.info.isDark); });
segInit($('#setVram'), async v => { S.settings = await api.setSettings({ vramMode: v }); toast('المحرك يعيد التشغيل بالإعداد الجديد…', 'warn'); });
$('#setTranslate').onchange = async e => { S.settings = await api.setSettings({ autoTranslate: e.target.checked }); };
$('#setConfirmSlow').onchange = async e => { S.settings = await api.setSettings({ confirmSlow: e.target.checked }); };
$('#chModels').onclick = async () => { const d = await api.chooseFolder('اختار مكان حفظ النماذج', S.settings.modelsDir); if (d) await changeModelsDir(d); };
$('#chOutput').onclick = async () => { const d = await api.chooseFolder('اختار مكان حفظ النتائج', S.settings.outputDir); if (d) { S.settings = await api.setSettings({ outputDir: d }); renderSettings(); toast('تم ✔ — النتائج الجديدة تنحفظ هنا', 'ok'); } };
$('#openOutput').onclick = () => api.openPath(S.settings.outputDir);
$('#engRestart').onclick = () => { api.engineRestart(); toast('إعادة تشغيل المحرك…', 'warn'); };
$('#engLog').onclick = () => api.engineLog();
$('#hwRecheck').onclick = () => maybeWelcome(true);

async function changeModelsDir(d) {
  const dir = /ibra|model/i.test(d.split(/[\\/]/).pop()) ? d : d.replace(/[\\/]+$/, '') + '\\IBRA AI STUDIO models';
  const hasAny = S.models && S.models.packs.some(p => p.status.installed || p.status.partial);
  if (hasAny) {
    const c = await confirmBox('نقل النماذج', `راح أنقل النماذج المنزلة للمكان الجديد:\n${dir}\nالنقل ياخذ وقت حسب الحجم.`, { okText: 'انقل' });
    if (!c) return;
  }
  await api.moveModels(dir);
  S.settings = await api.getSettings();
  await refreshModels(); renderSettings();
  toast('تم تغيير مكان النماذج ✔', 'ok');
}

async function renderDisks(el, onPick) {
  const disks = await api.disks();
  const cur = S.settings.modelsDir.slice(0, 3).toUpperCase();
  el.innerHTML = disks.map(d => `<div class="disk ${d.path.toUpperCase() === cur ? 'on' : ''}" data-disk="${esc(d.path)}"><b>${esc(d.path)}</b>فارغ ${fmtSize(d.free)} من ${fmtSize(d.total)}<div class="bar"><i style="width:${(1 - d.free / d.total) * 100}%"></i></div></div>`).join('');
  el.onclick = e => { const x = e.target.closest('[data-disk]'); if (x) onPick(x.dataset.disk); };
  return disks;
}
async function renderSettings() {
  const s = S.settings;
  $('#setModels').textContent = s.modelsDir; $('#setOutput').textContent = s.outputDir;
  segSet($('#setTheme'), s.theme); segSet($('#setVram'), s.vramMode);
  $('#setTranslate').checked = s.autoTranslate; $('#setConfirmSlow').checked = s.confirmSlow;
  renderDisks($('#setDisks'), d => changeModelsDir(d.replace(/[\\/]+$/, '') + '\\IBRA AI STUDIO\\models'));
  let txt = `الحالة: <b>${ENGINE_TXT[S.engine.state]}</b>`;
  if (S.engine.state === 'ready') {
    try { const st = await cf('/ibra/status'); txt += `<br>الجهاز: <span dir="ltr">${esc(st.device || '')}</span><br>ذاكرة الكارت: ${st.vram_total ? fmtSize(st.vram_total) : '—'} · الوضع: ${esc(st.vram_state || '')}<br>PyTorch: <span dir="ltr">${esc(st.torch)}</span>`; } catch (_) { }
  }
  $('#engineInfo').innerHTML = txt;
}

// ------------------------------------------------------------------ الترحيب وفحص الحاسبة
async function maybeWelcome(force) {
  if (!force && S.settings.firstRunDone) return;
  if (!$('#setupOv').hidden) return;
  if (!S.models) S.models = await api.models();
  const hw = S.hw;
  $('#welcomeHw').innerHTML = `<div>كارت الشاشة<b>${esc(hw.gpu ? hw.gpu.name : 'غير معروف')}</b></div><div>ذاكرة الكارت<b>${hw.gpu ? hw.gpu.vramGB + ' GB' : '—'}</b></div><div>الرام<b>${hw.ramGB} GB</b></div>`;
  let chosenDir = S.settings.modelsDir;
  const disks = await renderDisks($('#welcomeDisks'), d => {
    chosenDir = d.replace(/[\\/]+$/, '') + '\\IBRA AI STUDIO\\models';
    $$('#welcomeDisks .disk').forEach(x => x.classList.toggle('on', x.dataset.disk === d));
  });
  // نقترح القرص اللي بيه أكثر مساحة إذا مو C
  const best = disks.slice().sort((a, b) => b.free - a.free)[0];
  if (!force && best && !/^C:/i.test(best.path) && best.free > 40e9 && S.settings.modelsDir.startsWith(S.info.dataRoot)) {
    chosenDir = best.path.replace(/[\\/]+$/, '') + '\\IBRA AI STUDIO\\models';
    $$('#welcomeDisks .disk').forEach(x => x.classList.toggle('on', x.dataset.disk === best.path));
  }
  const recs = S.models.packs.filter(p => p.rating.level !== 'blocked');
  const defaultOn = new Set(['dreamshaper8', 'flux_schnell', 'wan_t2v', 'ltxv', 'esrgan', 'rembg', 'translator']);
  $('#welcomeModels').innerHTML = recs.map(p => `<label class="witem"><input type="checkbox" value="${p.id}" ${!p.status.installed && defaultOn.has(p.id) ? 'checked' : ''} ${p.status.installed ? 'disabled checked' : ''}>
    <div>${esc(p.name)} ${p.rating.level === 'slow' ? '<span class="tg slow">بطيء</span>' : '<span class="tg ok">مناسب</span>'}<small>${esc(p.speed)}${p.commercial === 'conditional' ? ' · ⚠ تجاري مشروط' : ''}</small></div>
    <span class="sz">${p.status.installed ? 'منزّل' : fmtSize(p.status.size)}</span></label>`).join('');
  const sum = () => { const ids = $$('#welcomeModels input:checked:not(:disabled)').map(i => i.value); const tot = S.models.packs.filter(p => ids.includes(p.id)).reduce((a, p) => a + p.status.size, 0); $('#welcomeSum').textContent = `المجموع: ${fmtSize(tot)} — التنزيل يكمل حتى لو طفيت البرنامج ورجعت فتحته.`; };
  $('#welcomeModels').onchange = sum; sum();
  $('#welcomeOv').hidden = false;
  $('#welcomeSkip').onclick = async () => { $('#welcomeOv').hidden = true; S.settings = await api.setSettings({ firstRunDone: true }); };
  $('#welcomeGo').onclick = async () => {
    $('#welcomeOv').hidden = true;
    if (chosenDir !== S.settings.modelsDir) { await api.moveModels(chosenDir); S.settings = await api.getSettings(); }
    S.settings = await api.setSettings({ firstRunDone: true });
    const ids = $$('#welcomeModels input:checked:not(:disabled)').map(i => i.value);
    // ننزلهم بالتسلسل: الأصغر أولاً حتى تكدر تبدي بسرعة
    const order = S.models.packs.filter(p => ids.includes(p.id)).sort((a, b) => a.status.size - b.status.size).map(p => p.id);
    go('models');
    (async () => {
      for (const id of order) {
        S.dl[id] = { received: 0, total: 0 }; await api.download(id); renderModels();
        await new Promise(r => { const off1 = api.onDlDone(d => { if (d.id === id) { off1(); off2(); off3(); r(); } }); const off2 = api.onDlError(d => { if (d.id === id) { off1(); off2(); off3(); r(); } }); const off3 = api.onDlCancel(d => { if (d.id === id) { off1(); off2(); off3(); r(); } }); });
      }
    })();
  };
}

// ------------------------------------------------------------------ البداية
(async function init() {
  [S.info, S.settings, S.hw] = await Promise.all([api.info(), api.getSettings(), api.hw()]);
  applyTheme(S.info.isDark);
  $('#aboutVer').textContent = 'v' + S.info.version;
  const g = S.hw.gpu;
  $('#hwPill').innerHTML = g ? `<span dir="ltr">${esc(g.name.replace(/NVIDIA GeForce /, ''))}</span><br>${g.vramGB}GB كارت · ${S.hw.ramGB}GB رام` : `${S.hw.ramGB}GB رام`;
  S.gallery = await api.galleryList();
  await refreshModels();
  updateEditUI();
  $$('#vidForm [data-vshow]').forEach(el => el.hidden = el.dataset.vshow !== S.vid.tab);
  renderQueue();
  setEngine(await api.engineStatus());
  if (!S.settings.firstRunDone && S.engine.state !== 'needs-setup' && !(await api.engineStatus()).needsSetup) maybeWelcome();
})();

document.querySelectorAll('form').forEach(f => f.addEventListener('submit', e => e.preventDefault()));
// واجهة صغيرة للاختبارات الآلية
window.__test = { setEditImage, queue: () => S.queue, base };

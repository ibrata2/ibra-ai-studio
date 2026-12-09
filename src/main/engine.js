// تشغيل محرك ComfyUI المخفي وتجهيزه أول مرة
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { torchIndex } = require('./hardware');

const MODEL_FOLDERS = ['checkpoints', 'loras', 'vae', 'text_encoders', 'diffusion_models', 'clip_vision', 'upscale_models',
  'animatediff_models', 'ibra_rembg', 'ibra_translate', 'embeddings'];

function freePort(start) {
  return new Promise(resolve => {
    const tryP = p => {
      const s = net.createServer();
      s.once('error', () => tryP(p + 1));
      s.once('listening', () => s.close(() => resolve(p)));
      s.listen(p, '127.0.0.1');
    };
    tryP(start);
  });
}

class Engine extends EventEmitter {
  constructor({ resourcesDir, dataRoot, getSettings, hw }) {
    super();
    this.resourcesDir = resourcesDir;            // engine/ داخل ملفات البرنامج
    this.dataRoot = dataRoot;
    this.getSettings = getSettings;
    this.hw = hw;
    this.dir = path.join(dataRoot, 'engine');
    this.proc = null;
    this.port = null;
    this.state = 'idle';                         // idle | needs-setup | setup | starting | ready | stopped | error
    this.mode = null;
    this.logFile = path.join(dataRoot, 'logs', 'engine.log');
    this.restarts = 0;
    // وضع التطوير: بايثون و ComfyUI جاهزين على الجهاز
    this.devPython = process.env.IBRA_DEV_PYTHON || null;
    this.devComfy = process.env.IBRA_DEV_COMFY || null;
  }

  get python() { return this.devPython || path.join(this.dir, 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python3'); }
  get comfyDir() { return this.devComfy || path.join(this.dir, 'ComfyUI'); }
  get url() { return `http://127.0.0.1:${this.port}`; }

  setState(s, extra = {}) { this.state = s; this.emit('state', { state: s, port: this.port, mode: this.mode, ...extra }); }

  log(line) {
    try { fs.mkdirSync(path.dirname(this.logFile), { recursive: true }); fs.appendFileSync(this.logFile, line); } catch (_) { }
  }

  resourceStamp() {
    try { return JSON.parse(fs.readFileSync(path.join(this.resourcesDir, 'engine-stamp.json'), 'utf8')); } catch (_) { return { version: 'dev' }; }
  }

  needsSetup() {
    if (this.devPython) return false;
    const ok = path.join(this.dir, 'packages-ok.json');
    if (!fs.existsSync(this.python) || !fs.existsSync(ok)) return true;
    try {
      const st = JSON.parse(fs.readFileSync(ok, 'utf8'));
      return st.stamp !== this.resourceStamp().version;
    } catch (_) { return true; }
  }

  // نسخ بايثون و ComfyUI من ملفات البرنامج لمجلد البيانات (حتى المكتبات تنزل هناك)
  async copyEngine(progress) {
    const stamp = this.resourceStamp();
    fs.mkdirSync(this.dir, { recursive: true });
    if (!fs.existsSync(this.python)) {
      progress({ step: 'copy', text: 'نسخ بايثون…' });
      await fs.promises.cp(path.join(this.resourcesDir, 'python'), path.join(this.dir, 'python'), { recursive: true });
    }
    const cur = path.join(this.dir, 'engine-stamp.json');
    let have = null;
    try { have = JSON.parse(fs.readFileSync(cur, 'utf8')).version; } catch (_) { }
    if (have !== stamp.version || !fs.existsSync(this.comfyDir)) {
      progress({ step: 'copy', text: 'نسخ محرك ComfyUI…' });
      await fs.promises.rm(this.comfyDir, { recursive: true, force: true });
      await fs.promises.cp(path.join(this.resourcesDir, 'ComfyUI'), this.comfyDir, { recursive: true });
      for (const f of ['requirements-ibra.txt', 'get-pip.py']) {
        const src = path.join(this.resourcesDir, f);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(this.dir, f));
      }
      fs.writeFileSync(cur, JSON.stringify(stamp));
    }
  }

  pip(args, progress, label) {
    return new Promise((resolve, reject) => {
      const full = ['-s', '-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check',
        '--progress-bar', 'raw', '--cache-dir', path.join(this.dataRoot, 'pip-cache'), ...args];
      const run = (useResume) => {
        const a = useResume ? [...full, '--resume-retries', '20'] : full;
        this.log(`\n> pip ${a.join(' ')}\n`);
        const p = spawn(this.python, a, { cwd: this.dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
        let errTail = '', current = '';
        const onData = d => {
          const s = d.toString();
          this.log(s);
          for (const line of s.split(/\r?\n/)) {
            let m = line.match(/Progress (\d+) of (\d+)/);
            if (m) { progress({ step: label, text: current, received: +m[1], total: +m[2] }); continue; }
            m = line.match(/^(?:Collecting|Downloading|Installing collected packages:)\s*(.+)/);
            if (m) { current = line.trim().slice(0, 120); progress({ step: label, text: current }); }
          }
        };
        p.stdout.on('data', onData);
        p.stderr.on('data', d => { errTail = (errTail + d.toString()).slice(-3000); onData(d); });
        p.on('error', reject);
        p.on('close', code => {
          if (code === 0) return resolve();
          if (useResume && /no such option: --resume-retries/.test(errTail)) return run(false);
          reject(new Error(errTail.split('\n').filter(Boolean).slice(-4).join('\n') || ('pip exit ' + code)));
        });
      };
      run(true);
    });
  }

  // التجهيز أول مرة: بايثون + PyTorch + مكتبات ComfyUI
  async setup() {
    if (this.state === 'setup') return;
    this.setState('setup');
    const progress = p => this.emit('setup-progress', p);
    try {
      await this.copyEngine(progress);
      progress({ step: 'pip', text: 'تجهيز أداة pip…' });
      const hasPip = await new Promise(r => {
        const p = spawn(this.python, ['-s', '-m', 'pip', '--version'], { windowsHide: true });
        p.on('close', c => r(c === 0)); p.on('error', () => r(false));
      });
      if (!hasPip) {
        await new Promise((resolve, reject) => {
          const p = spawn(this.python, [path.join(this.dir, 'get-pip.py'), '--no-warn-script-location'], { cwd: this.dir, windowsHide: true });
          p.stdout.on('data', d => this.log(d.toString())); p.stderr.on('data', d => this.log(d.toString()));
          p.on('close', c => c === 0 ? resolve() : reject(new Error('فشل تجهيز pip — تأكد من النت')));
          p.on('error', reject);
        });
      }
      const idx = torchIndex(this.hw);
      progress({ step: 'torch', text: `تنزيل PyTorch (${idx.tag}) — الحجم كبير (~2.5GB)، مرة وحدة بس…` });
      await this.pip(['torch', 'torchvision', 'torchaudio', '--index-url', idx.url], progress, 'torch');
      progress({ step: 'deps', text: 'تنزيل مكتبات المحرك…' });
      await this.pip(['-r', path.join(this.dir, 'requirements-ibra.txt')], progress, 'deps');
      fs.writeFileSync(path.join(this.dir, 'packages-ok.json'), JSON.stringify({ stamp: this.resourceStamp().version, torch: idx.tag, at: new Date().toISOString() }));
      progress({ step: 'done', text: 'المحرك جاهز ✔' });
      this.emit('setup-done');
      return true;
    } catch (e) {
      this.log('\nSETUP ERROR: ' + e.stack + '\n');
      this.setState('error', { error: 'فشل تجهيز المحرك: ' + e.message });
      throw e;
    }
  }

  writeExtraPaths() {
    const s = this.getSettings();
    for (const f of MODEL_FOLDERS) fs.mkdirSync(path.join(s.modelsDir, f), { recursive: true });
    const y = ['ibra:', `  base_path: ${JSON.stringify(s.modelsDir)}`, '  is_default: true',
      '  checkpoints: checkpoints', '  loras: loras', '  vae: vae', '  text_encoders: text_encoders', '  clip: text_encoders',
      '  diffusion_models: diffusion_models', '  unet: diffusion_models', '  clip_vision: clip_vision',
      '  upscale_models: upscale_models', '  animatediff_models: animatediff_models', '  embeddings: embeddings', ''].join('\n');
    const p = path.join(this.dataRoot, 'extra_model_paths.yaml');
    fs.writeFileSync(p, y);
    return p;
  }

  async start(mode) {
    if (this.proc) return;
    if (this.needsSetup()) { this.setState('needs-setup'); return; }
    const s = this.getSettings();
    this.mode = mode || s.vramMode || 'lowvram';
    this.port = await freePort(8189);
    const out = s.outputDir, inp = path.join(this.dataRoot, 'input');
    fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(inp, { recursive: true });
    fs.mkdirSync(path.join(this.dataRoot, 'comfy-user'), { recursive: true });
    const args = ['-s', path.join(this.comfyDir, 'main.py'), '--listen', '127.0.0.1', '--port', String(this.port),
      '--enable-cors-header', '*', '--disable-auto-launch', '--preview-method', 'none',
      '--output-directory', out, '--input-directory', inp, '--user-directory', path.join(this.dataRoot, 'comfy-user'),
      '--extra-model-paths-config', this.writeExtraPaths()];
    const nvidia = this.hw.gpu && this.hw.gpu.nvidia;
    if (!nvidia) args.push('--cpu');
    else if (this.mode === 'novram') args.push('--novram');
    else if (this.mode === 'lowvram') args.push('--lowvram', '--reserve-vram', '0.4');
    this.setState('starting');
    this.log(`\n===== ${new Date().toISOString()} start ${this.mode}\n`);
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', IBRA_MODELS_DIR: s.modelsDir,
      PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True' };
    const p = spawn(this.python, args, { cwd: this.comfyDir, windowsHide: true, env });
    this.proc = p;
    this.tail = '';
    const onOut = d => { const t = d.toString(); this.log(t); this.tail = (this.tail + t).slice(-4000); };
    p.stdout.on('data', onOut); p.stderr.on('data', onOut);
    p.on('error', e => { this.proc = null; this.setState('error', { error: 'ما اشتغل المحرك: ' + e.message }); });
    p.on('close', code => {
      const was = this.state;
      this.proc = null;
      if (this.stopping) { this.stopping = false; this.setState('stopped'); return; }
      this.log(`\n[engine exited ${code}]\n`);
      if (was === 'ready' && this.restarts < 3) { this.restarts++; this.setState('starting', { note: 'المحرك توقف، إعادة تشغيل…' }); setTimeout(() => this.start(this.mode), 1500); return; }
      this.setState('error', { error: 'المحرك توقف. آخر سطور السجل:\n' + this.tail.split('\n').slice(-8).join('\n') });
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 240000) {
      if (!this.proc) return;
      try {
        const r = await fetch(this.url + '/system_stats');
        if (r.ok) { this.setState('ready'); return; }
      } catch (_) { }
      await new Promise(r => setTimeout(r, 1000));
    }
    this.setState('error', { error: 'المحرك تأخر بالتشغيل' });
  }

  stop() {
    return new Promise(resolve => {
      if (!this.proc) return resolve();
      this.stopping = true;
      const p = this.proc;
      p.once('close', () => resolve());
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
        else p.kill('SIGTERM');
      } catch (_) { resolve(); }
      setTimeout(resolve, 8000);
    });
  }

  async restart(mode) { await this.stop(); this.restarts = 0; await this.start(mode); }
}

module.exports = { Engine, MODEL_FOLDERS };

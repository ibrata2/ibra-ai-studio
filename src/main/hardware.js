// فحص كارت الشاشة والذاكرة
const os = require('os');
const { execFile } = require('child_process');

function run(cmd, args, timeout = 8000) {
  return new Promise(res => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, out) => res(err ? null : String(out)));
  });
}

async function detect() {
  const ramGB = Math.round(os.totalmem() / 1024 ** 3);
  const info = { ramGB, cpu: (os.cpus()[0] || {}).model || '', cores: os.cpus().length, platform: process.platform, gpu: null, cudaVersion: null };
  const q = await run('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']);
  if (q && q.trim()) {
    const [name, mem, driver] = q.trim().split('\n')[0].split(',').map(s => s.trim());
    const vramGB = Math.round((parseInt(mem, 10) || 0) / 1024 * 10) / 10;
    info.gpu = { name, vramGB, driver, nvidia: true };
    const full = await run('nvidia-smi', []);
    const m = full && full.match(/CUDA Version:\s*([\d.]+)/);
    if (m) info.cudaVersion = m[1];
  } else if (process.platform === 'win32') {
    // ماكو NVIDIA — نجيب اسم الكارت للعرض فقط
    const w = await run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name']);
    if (w && w.trim()) info.gpu = { name: w.trim(), vramGB: 0, nvidia: false };
  }
  return info;
}

// اختيار نسخة PyTorch على قد تعريف الكارت
function torchIndex(hw) {
  if (!hw.gpu || !hw.gpu.nvidia) return { tag: 'cpu', url: 'https://download.pytorch.org/whl/cpu' };
  const v = parseFloat(hw.cudaVersion || '0');
  let tag = 'cu118';
  if (v >= 12.8) tag = 'cu128';
  else if (v >= 12.6) tag = 'cu126';
  else if (v >= 12.4) tag = 'cu124';
  return { tag, url: 'https://download.pytorch.org/whl/' + tag };
}

module.exports = { detect, torchIndex };

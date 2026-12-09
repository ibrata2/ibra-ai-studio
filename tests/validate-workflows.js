// يتحقق إن كل طلبات البرنامج مقبولة من محرك ComfyUI الحقيقي (أسماء العقد والمدخلات والوصلات)
// الاستخدام: node tests/validate-workflows.js http://127.0.0.1:8189
const WF = require('../src/renderer/workflows.js');
const base = process.argv[2] || 'http://127.0.0.1:8189';

const M = {
  sd15: { family: 'sd15', files: { ckpt: 'v1-5-pruned-emaonly-fp16.safetensors' } },
  sdxl: { family: 'sdxl', files: { ckpt: 'sd_xl_base_1.0.safetensors' } },
  flux: { family: 'flux', files: { unet: 'flux1-schnell-Q4_K_S.gguf', t5: 't5-v1_1-xxl-encoder-Q4_K_M.gguf', clipl: 'clip_l.safetensors', vae: 'ae.safetensors' } },
  wan: { family: 'wan', files: { unet: 'wan2.1_t2v_1.3B_fp16.safetensors', te: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', vae: 'wan_2.1_vae.safetensors' } },
  wanfun: { family: 'wanfun', files: { unet: 'wan2.1_fun_inp_1.3B_bf16.safetensors', te: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', vae: 'wan_2.1_vae.safetensors', clipvision: 'clip_vision_h.safetensors' } },
  ltx: { family: 'ltx', files: { ckpt: 'ltxv-2b-0.9.6-distilled-04-25.safetensors', te: 't5xxl_fp8_e4m3fn.safetensors' } },
  animatediff: { family: 'animatediff', files: { ckpt: 'v1-5-pruned-emaonly-fp16.safetensors', motion: 'mm_sd_v15_v2.ckpt' } }
};
const P = { prompt: 'شاب يحمل علم العشيرة الفلانية', promptEn: 'a young man holding a flag', style: 'tattoo', ratio: 'story', quality: 'medium',
  loras: [{ name: 'test_lora.safetensors', strength: 0.8 }], image: 'test.png', mask: 'mask.png' };

const cases = [];
for (const k of ['sd15', 'sdxl', 'flux']) {
  cases.push([`صورة من نص ${k}`, WF.txt2img(P, M[k])]);
  cases.push([`صورة←صورة ${k}`, WF.img2img(P, M[k])]);
  cases.push([`inpaint ${k}`, WF.inpaint(P, M[k])]);
  cases.push([`outpaint ${k}`, WF.inpaint({ ...P, outpaint: { left: 128, right: 128, top: 0, bottom: 0 } }, M[k])]);
}
cases.push(['إزالة خلفية', WF.removeBg(P)]);
cases.push(['تكبير x4', WF.upscale({ ...P, upscaleModel: 'RealESRGAN_x4plus.pth', factor: 4 })]);
cases.push(['تكبير x2', WF.upscale({ ...P, upscaleModel: 'RealESRGAN_x4plus.pth', factor: 2 })]);
cases.push(['Wan نص←فيديو', WF.video({ ...P, image: null, seconds: 3, speed: 'normal', motion: 'zoomin' }, M.wan)]);
cases.push(['Wan صورة←فيديو', WF.video({ ...P, seconds: 5, motion: 'orbit' }, M.wanfun)]);
cases.push(['LTX نص←فيديو', WF.video({ ...P, image: null, seconds: 4 }, M.ltx)]);
cases.push(['LTX صورة←فيديو', WF.video({ ...P, seconds: 2 }, M.ltx)]);
cases.push(['AnimateDiff', WF.video({ ...P, image: null, seconds: 3, speed: 'fast' }, M.animatediff)]);

(async () => {
  let bad = 0;
  await fetch(base + '/queue', { method: 'POST', body: JSON.stringify({ clear: true }) });
  for (const [name, { graph, meta }] of cases) {
    const r = await fetch(base + '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: graph, client_id: 'test' }) });
    const j = await r.json();
    if (r.status === 200 && j.prompt_id) {
      console.log('✔', name, JSON.stringify(meta));
      await fetch(base + '/queue', { method: 'POST', body: JSON.stringify({ delete: [j.prompt_id] }) });
    } else { bad++; console.log('✘', name, JSON.stringify(j).slice(0, 900)); }
  }
  await fetch(base + '/interrupt', { method: 'POST' });
  console.log(bad ? `فشل ${bad}` : `كل الطلبات (${cases.length}) صحيحة`);
  process.exit(bad ? 1 : 0);
})();

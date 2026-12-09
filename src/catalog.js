// قائمة النماذج المقترحة لحاسبة بكارت 4GB VRAM و 32GB رام
// commercial: yes = تجاري مسموح | conditional = تجاري مشروط | no = غير تجاري
const HF = 'https://huggingface.co/';
const GB = 1e9, MB = 1e6;

const WAN_TE = { folder: 'text_encoders', name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', size: 6.74 * GB,
  urls: [HF + 'Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors'] };
const WAN_VAE = { folder: 'vae', name: 'wan_2.1_vae.safetensors', size: 254 * MB,
  urls: [HF + 'Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors'] };
const T5_FP8 = { folder: 'text_encoders', name: 't5xxl_fp8_e4m3fn.safetensors', size: 4.89 * GB,
  urls: [HF + 'comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp8_e4m3fn.safetensors'] };

const PACKS = [
  // ---------------------------------------------------------------- صور
  {
    id: 'sd15', kind: 'image', family: 'sd15', recommended: true,
    name: 'Stable Diffusion 1.5',
    desc: 'النموذج الأساسي الكلاسيكي — سريع جداً على كارتك، مناسب للتجارب والتعديل والتوسيع.',
    license: 'CreativeML OpenRAIL-M', commercial: 'yes',
    licenseNote: 'تجاري مسموح، مع منع الاستخدامات الضارة المذكورة بالرخصة.',
    speed: 'صورة 512×512 ≈ 8–15 ثانية', ramMin: 8, vramMin: 2, vramGood: 4,
    files: [{ folder: 'checkpoints', name: 'v1-5-pruned-emaonly-fp16.safetensors', size: 2.13 * GB,
      urls: [HF + 'Comfy-Org/stable-diffusion-v1-5-archive/resolve/main/v1-5-pruned-emaonly-fp16.safetensors'] }]
  },
  {
    id: 'dreamshaper8', kind: 'image', family: 'sd15', recommended: true,
    name: 'DreamShaper 8 (مدرّب على SD 1.5)',
    desc: 'نسخة مدربة على SD 1.5 — ألوان وتفاصيل أحلى بكثير، واقعي وفني، وبنفس السرعة.',
    license: 'CreativeML OpenRAIL-M', commercial: 'yes',
    licenseNote: 'تجاري مسموح، مع منع الاستخدامات الضارة المذكورة بالرخصة.',
    speed: 'صورة 512×768 ≈ 10–18 ثانية', ramMin: 8, vramMin: 2, vramGood: 4,
    files: [{ folder: 'checkpoints', name: 'DreamShaper_8_pruned.safetensors', size: 2.13 * GB,
      urls: [HF + 'Lykon/DreamShaper/resolve/main/DreamShaper_8_pruned.safetensors'] }]
  },
  {
    id: 'flux_schnell', kind: 'image', family: 'flux', recommended: true,
    name: 'FLUX.1 schnell — GGUF Q4',
    desc: 'أعلى جودة بالقائمة، يفهم الوصف بدقة ويكتب نصوص إنكليزية بالصورة. نسخة مضغوطة Q4 تشتغل بتحميل جزء على الرام.',
    license: 'Apache 2.0', commercial: 'yes', licenseNote: 'مفتوح بالكامل وتجاري مسموح.',
    speed: 'صورة 768×768 ≈ 1–2 دقيقة (أول مرة أبطأ للتحميل)', ramMin: 16, vramMin: 3, vramGood: 8,
    files: [
      { folder: 'diffusion_models', name: 'flux1-schnell-Q4_K_S.gguf', size: 6.78 * GB,
        urls: [HF + 'city96/FLUX.1-schnell-gguf/resolve/main/flux1-schnell-Q4_K_S.gguf'] },
      { folder: 'text_encoders', name: 't5-v1_1-xxl-encoder-Q4_K_M.gguf', size: 2.9 * GB,
        urls: [HF + 'city96/t5-v1_1-xxl-encoder-gguf/resolve/main/t5-v1_1-xxl-encoder-Q4_K_M.gguf'] },
      { folder: 'text_encoders', name: 'clip_l.safetensors', size: 246 * MB,
        urls: [HF + 'comfyanonymous/flux_text_encoders/resolve/main/clip_l.safetensors'] },
      { folder: 'vae', name: 'ae.safetensors', size: 335 * MB,
        urls: [HF + 'Comfy-Org/Lumina_Image_2.0_Repackaged/resolve/main/split_files/vae/ae.safetensors',
               HF + 'black-forest-labs/FLUX.1-schnell/resolve/main/ae.safetensors'] }
    ]
  },
  {
    id: 'sdxl', kind: 'image', family: 'sdxl', recommended: false,
    name: 'SDXL 1.0',
    desc: 'دقة أعلى (1024) وتفاصيل أكثر من SD 1.5. يشتغل على كارتك بوضع الذاكرة المنخفضة لكن بطيء.',
    license: 'CreativeML OpenRAIL++-M', commercial: 'yes',
    licenseNote: 'تجاري مسموح، مع منع الاستخدامات الضارة المذكورة بالرخصة.',
    speed: 'صورة 1024×1024 ≈ 1.5–3 دقائق', ramMin: 16, vramMin: 3, vramGood: 8,
    files: [{ folder: 'checkpoints', name: 'sd_xl_base_1.0.safetensors', size: 6.94 * GB,
      urls: [HF + 'stabilityai/stable-diffusion-xl-base-1.0/resolve/main/sd_xl_base_1.0.safetensors'] }]
  },

  // -------------------------------------------------------------- فيديو
  {
    id: 'wan_t2v', kind: 'video', family: 'wan', recommended: true,
    name: 'Wan 2.1 — 1.3B (نص ← فيديو)',
    desc: 'أفضل نموذج فيديو مفتوح يشتغل على 4GB. حركة طبيعية ودقة 480p.',
    license: 'Apache 2.0', commercial: 'yes', licenseNote: 'مفتوح بالكامل وتجاري مسموح.',
    speed: 'مقطع 3 ثواني ≈ 8–15 دقيقة', ramMin: 16, vramMin: 3, vramGood: 8,
    files: [
      { folder: 'diffusion_models', name: 'wan2.1_t2v_1.3B_fp16.safetensors', size: 2.84 * GB,
        urls: [HF + 'Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors'] },
      WAN_TE, WAN_VAE
    ]
  },
  {
    id: 'wan_i2v', kind: 'video', family: 'wanfun', recommended: true,
    name: 'Wan 2.1 Fun InP — 1.3B (صورة ← فيديو)',
    desc: 'يحرك صورتك ويحولها لفيديو، تتحكم بالحركة بالوصف (تقريب، دوران، مشي…). يستخدم مع تطويل الفيديو.',
    license: 'Apache 2.0', commercial: 'yes', licenseNote: 'مفتوح بالكامل وتجاري مسموح.',
    speed: 'مقطع 3 ثواني ≈ 10–18 دقيقة', ramMin: 16, vramMin: 3, vramGood: 8,
    files: [
      { folder: 'diffusion_models', name: 'wan2.1_fun_inp_1.3B_bf16.safetensors', size: 3.13 * GB,
        urls: [HF + 'Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/diffusion_models/wan2.1_fun_inp_1.3B_bf16.safetensors'] },
      { folder: 'clip_vision', name: 'clip_vision_h.safetensors', size: 1.26 * GB,
        urls: [HF + 'Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/clip_vision/clip_vision_h.safetensors'] },
      WAN_TE, WAN_VAE
    ]
  },
  {
    id: 'ltxv', kind: 'video', family: 'ltx', recommended: true,
    name: 'LTX-Video 2B (نسخة مقطّرة سريعة)',
    desc: 'أسرع نموذج فيديو بالقائمة — نص ← فيديو وصورة ← فيديو بـ 8 خطوات فقط.',
    license: 'LTX-Video Open Weights License', commercial: 'conditional',
    licenseNote: 'تنبيه: الاستخدام التجاري مشروط حسب رخصة Lightricks (مسموح للأفراد والشركات الصغيرة بشروط) — اقرأ الرخصة قبل البيع.',
    speed: 'مقطع 4 ثواني ≈ 2–5 دقائق', ramMin: 16, vramMin: 3, vramGood: 8,
    files: [
      { folder: 'checkpoints', name: 'ltxv-2b-0.9.6-distilled-04-25.safetensors', size: 6.34 * GB,
        urls: [HF + 'Lightricks/LTX-Video/resolve/main/ltxv-2b-0.9.6-distilled-04-25.safetensors'] },
      T5_FP8
    ]
  },
  {
    id: 'animatediff', kind: 'video', family: 'animatediff', recommended: false,
    name: 'AnimateDiff v2 (على SD 1.5)',
    desc: 'حركة بسيطة وخفيفة فوق نماذج SD 1.5 (يحتاج SD 1.5 أو DreamShaper منزّل).',
    license: 'Apache 2.0', commercial: 'yes', licenseNote: 'تجاري مسموح (ونموذج SD 1.5 المستخدم معه رخصته OpenRAIL-M).',
    speed: 'مقطع 2 ثانية ≈ 1–3 دقائق', ramMin: 8, vramMin: 2, vramGood: 4,
    requiresFamily: 'sd15',
    files: [{ folder: 'animatediff_models', name: 'mm_sd_v15_v2.ckpt', size: 1.82 * GB,
      urls: [HF + 'guoyww/animatediff/resolve/main/mm_sd_v15_v2.ckpt'] }]
  },

  // ---------------------------------------------------------------- أدوات
  {
    id: 'esrgan', kind: 'tool', family: 'upscale', recommended: true,
    name: 'Real-ESRGAN x4 (تكبير الدقة)',
    desc: 'يكبر الصورة 2× أو 4× ويحافظ على الحدة والتفاصيل.',
    license: 'BSD-3-Clause', commercial: 'yes', licenseNote: 'تجاري مسموح.',
    speed: 'صورة ≈ 5–20 ثانية', ramMin: 4, vramMin: 1, vramGood: 2,
    files: [{ folder: 'upscale_models', name: 'RealESRGAN_x4plus.pth', size: 67 * MB,
      urls: ['https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth'] }]
  },
  {
    id: 'esrgan_anime', kind: 'tool', family: 'upscale', recommended: false,
    name: 'Real-ESRGAN x4 أنمي/رسوم',
    desc: 'نسخة مخصصة لتكبير الرسوم والأنمي والتصاميم ذات الخطوط.',
    license: 'BSD-3-Clause', commercial: 'yes', licenseNote: 'تجاري مسموح.',
    speed: 'صورة ≈ 3–10 ثواني', ramMin: 4, vramMin: 1, vramGood: 2,
    files: [{ folder: 'upscale_models', name: 'RealESRGAN_x4plus_anime_6B.pth', size: 18 * MB,
      urls: ['https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth'] }]
  },
  {
    id: 'rembg', kind: 'tool', family: 'rembg', recommended: true,
    name: 'ISNet — إزالة الخلفية',
    desc: 'يقص العنصر الرئيسي ويطلع صورة PNG شفافة.',
    license: 'Apache 2.0', commercial: 'yes', licenseNote: 'تجاري مسموح.',
    speed: 'صورة ≈ 2–6 ثواني', ramMin: 4, vramMin: 0, vramGood: 1,
    files: [{ folder: 'ibra_rembg', name: 'isnet-general-use.onnx', size: 179 * MB,
      urls: ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx'] }]
  },
  {
    id: 'translator', kind: 'tool', family: 'translate', recommended: true,
    name: 'مترجم عربي ← إنكليزي (opus-mt)',
    desc: 'يترجم الوصف العربي للإنكليزي محلياً بدون نت حتى النماذج تفهمه.',
    license: 'CC-BY 4.0', commercial: 'yes', licenseNote: 'تجاري مسموح مع ذكر المصدر (Helsinki-NLP).',
    speed: 'فوري تقريباً', ramMin: 2, vramMin: 0, vramGood: 0,
    files: ['config.json', 'pytorch_model.bin', 'source.spm', 'target.spm', 'vocab.json', 'tokenizer_config.json', 'generation_config.json']
      .map(n => ({ folder: 'ibra_translate/opus-mt-ar-en', name: n, size: n === 'pytorch_model.bin' ? 310 * MB : 1 * MB,
        urls: [HF + 'Helsinki-NLP/opus-mt-ar-en/resolve/main/' + n], optional: n === 'generation_config.json' }))
  }
];

// تقييم النموذج على قد الحاسبة: ok | slow | blocked
function rateFor(pack, hw) {
  if (!hw) return { level: 'ok', reason: '' };
  const vram = hw.gpu ? hw.gpu.vramGB : 0;
  if (hw.ramGB && hw.ramGB + 0.5 < pack.ramMin)
    return { level: 'blocked', reason: `يحتاج رام ${pack.ramMin}GB على الأقل وحاسبتك ${hw.ramGB}GB` };
  if (!hw.gpu || !hw.gpu.nvidia) {
    if (pack.kind === 'video') return { level: 'blocked', reason: 'الفيديو يحتاج كارت NVIDIA' };
    if (pack.vramMin > 0) return { level: 'slow', reason: 'ماكو كارت NVIDIA — راح يشتغل على المعالج وبطيء جداً' };
    return { level: 'ok', reason: '' };
  }
  if (vram + 0.2 < pack.vramMin)
    return { level: 'blocked', reason: `يحتاج كارت ${pack.vramMin}GB على الأقل وكارتك ${vram}GB` };
  if (vram + 0.2 < pack.vramGood)
    return { level: 'slow', reason: `يشتغل بوضع الذاكرة المنخفضة (كارتك ${vram}GB) — راح يكون أبطأ` };
  return { level: 'ok', reason: '' };
}

module.exports = { PACKS, rateFor };

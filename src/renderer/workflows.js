// بناء طلبات ComfyUI (API format) لكل قسم بالبرنامج
(function (root) {
  const STYLES = {
    none: { label: 'بدون ستايل', pos: '', neg: '' },
    realistic: { label: 'واقعي', pos: 'photorealistic, ultra detailed, natural lighting, 85mm photo, sharp focus', neg: 'cartoon, drawing, anime, painting, cgi' },
    cartoon: { label: 'كرتون', pos: 'cartoon style, bold outlines, vibrant flat colors, fun illustration', neg: 'photo, realistic' },
    anime: { label: 'أنمي', pos: 'anime style, cel shading, detailed anime illustration, studio quality', neg: 'photo, realistic, 3d' },
    render3d: { label: 'ثلاثي الأبعاد', pos: '3d render, octane render, soft studio lighting, high detail, pixar style', neg: 'flat, sketch, photo' },
    oil: { label: 'رسم زيتي', pos: 'oil painting, thick brush strokes, classical fine art, canvas texture', neg: 'photo, 3d, digital' },
    tattoo: { label: 'تاتو / ستنسل', pos: 'tattoo stencil design, clean black linework, high contrast, white background, blackwork, line art', neg: 'color, shading gradient, photo, background clutter, blurry' },
    watercolor: { label: 'ألوان مائية', pos: 'watercolor painting, soft washes, paper texture', neg: 'photo, 3d' },
    cinematic: { label: 'سينمائي', pos: 'cinematic still, dramatic lighting, film grain, anamorphic, color graded', neg: 'cartoon, flat' },
    logo: { label: 'شعار / أيقونة', pos: 'minimal vector logo, flat design, centered, clean background', neg: 'photo, clutter, text artifacts' }
  };
  const BASE_NEG = 'low quality, worst quality, blurry, deformed, bad anatomy, extra fingers, watermark, text artifacts';

  const RATIOS = { square: [1, 1], story: [9, 16], post: [4, 5], wide: [16, 9] };
  const RATIO_LABELS = { square: 'مربع 1:1', story: 'ستوري 9:16', post: 'بوست 4:5', wide: 'عرضي 16:9' };

  // الجودة: [الضلع القصير، الخطوات]
  const QUALITY = {
    sd15: { fast: [512, 15, 6.5], medium: [512, 25, 7], high: [640, 32, 7] },
    sdxl: { fast: [768, 15, 6], medium: [896, 25, 6.5], high: [1024, 32, 7] },
    flux: { fast: [640, 2, 1], medium: [768, 4, 1], high: [1024, 6, 1] }
  };

  function round(v, m) { return Math.max(m, Math.round(v / m) * m); }
  function dims(ratio, short, mult) {
    const [a, b] = RATIOS[ratio] || RATIOS.square;
    mult = mult || 8;
    // نحافظ على نفس عدد البكسلات تقريباً (حتى ما تنضغط ذاكرة الكارت) مع زيادة بسيطة للقياسات الطويلة
    const area = short * short * (a === b ? 1 : 1.2);
    const w = Math.sqrt(area * a / b), h = Math.sqrt(area * b / a);
    return [round(w, mult), round(h, mult)];
  }

  function seed(s) { return (s === undefined || s === null || s < 0) ? Math.floor(Math.random() * 2 ** 48) : s; }

  function prompts(p) {
    const st = STYLES[p.style] || STYLES.none;
    const pos = [p.promptEn || p.prompt, st.pos].filter(Boolean).join(', ');
    const neg = [p.negative, st.neg, BASE_NEG].filter(Boolean).join(', ');
    return { pos, neg };
  }

  // ---------------------------------------------------------------- محمّل النموذج
  // يرجع { g, model:[id,i], clip:[id,i], vae:[id,i] }
  function loader(g, m, loras) {
    let model, clip, vae;
    if (m.family === 'flux') {
      g.unet = { class_type: 'UnetLoaderGGUF', inputs: { unet_name: m.files.unet } };
      g.clip = { class_type: 'DualCLIPLoaderGGUF', inputs: { clip_name1: m.files.t5, clip_name2: m.files.clipl, type: 'flux' } };
      g.vae = { class_type: 'VAELoader', inputs: { vae_name: m.files.vae } };
      model = ['unet', 0]; clip = ['clip', 0]; vae = ['vae', 0];
    } else {
      g.ckpt = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: m.files.ckpt } };
      model = ['ckpt', 0]; clip = ['ckpt', 1]; vae = ['ckpt', 2];
    }
    (loras || []).forEach((l, i) => {
      const id = 'lora' + i;
      g[id] = { class_type: 'LoraLoader', inputs: { model, clip, lora_name: l.name, strength_model: l.strength, strength_clip: l.strength } };
      model = [id, 0]; clip = [id, 1];
    });
    return { model, clip, vae };
  }

  function sampler(m, q, p) {
    if (m.family === 'flux') return { sampler_name: 'euler', scheduler: 'simple', cfg: 1 };
    return { sampler_name: 'dpmpp_2m', scheduler: 'karras', cfg: p.cfg || q[2] };
  }

  // ---------------------------------------------------------------- صورة من نص
  function txt2img(p, m) {
    const g = {};
    const L = loader(g, m, p.loras);
    const q = QUALITY[m.family][p.quality || 'medium'];
    const [w, h] = p.width ? [p.width, p.height] : dims(p.ratio, q[0], m.family === 'sd15' ? 8 : 16);
    const { pos, neg } = prompts(p);
    const s = sampler(m, q, p);
    g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: L.clip } };
    g.neg = { class_type: 'CLIPTextEncode', inputs: { text: m.family === 'flux' ? '' : neg, clip: L.clip } };
    g.latent = { class_type: m.family === 'flux' ? 'EmptySD3LatentImage' : 'EmptyLatentImage', inputs: { width: w, height: h, batch_size: 1 } };
    g.ks = { class_type: 'KSampler', inputs: { model: L.model, seed: seed(p.seed), steps: p.steps || q[1], cfg: s.cfg,
      sampler_name: s.sampler_name, scheduler: s.scheduler, positive: ['pos', 0], negative: ['neg', 0], latent_image: ['latent', 0], denoise: 1 } };
    g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: L.vae } };
    g.save = { class_type: 'SaveImage', inputs: { images: ['dec', 0], filename_prefix: 'IBRA/image' } };
    return { graph: g, meta: { width: w, height: h, seed: g.ks.inputs.seed, steps: g.ks.inputs.steps } };
  }

  // ---------------------------------------------------------------- صورة ← صورة
  function img2img(p, m) {
    const g = {};
    const L = loader(g, m, p.loras);
    const q = QUALITY[m.family][p.quality || 'medium'];
    const { pos, neg } = prompts(p);
    const s = sampler(m, q, p);
    g.img = { class_type: 'LoadImage', inputs: { image: p.image } };
    g.enc = { class_type: 'VAEEncode', inputs: { pixels: ['img', 0], vae: L.vae } };
    g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: L.clip } };
    g.neg = { class_type: 'CLIPTextEncode', inputs: { text: m.family === 'flux' ? '' : neg, clip: L.clip } };
    g.ks = { class_type: 'KSampler', inputs: { model: L.model, seed: seed(p.seed), steps: Math.max(p.steps || q[1], m.family === 'flux' ? 4 : 1), cfg: s.cfg,
      sampler_name: s.sampler_name, scheduler: s.scheduler, positive: ['pos', 0], negative: ['neg', 0], latent_image: ['enc', 0], denoise: p.strength ?? 0.6 } };
    g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: L.vae } };
    g.save = { class_type: 'SaveImage', inputs: { images: ['dec', 0], filename_prefix: 'IBRA/edit' } };
    return { graph: g, meta: { seed: g.ks.inputs.seed } };
  }

  // -------------------------------------------------- مسح وإعادة رسم / توسيع
  function inpaint(p, m) {
    const g = {};
    const L = loader(g, m, p.loras);
    const q = QUALITY[m.family][p.quality || 'medium'];
    const { pos, neg } = prompts(p);
    const s = sampler(m, q, p);
    g.img = { class_type: 'LoadImage', inputs: { image: p.image } };
    let pixels = ['img', 0], mask;
    if (p.outpaint) {
      const o = p.outpaint;
      g.pad = { class_type: 'ImagePadForOutpaint', inputs: { image: ['img', 0], left: o.left, top: o.top, right: o.right, bottom: o.bottom, feathering: 40 } };
      pixels = ['pad', 0]; mask = ['pad', 1];
    } else {
      g.mask = { class_type: 'LoadImageMask', inputs: { image: p.mask, channel: 'red' } };
      mask = ['mask', 0];
    }
    g.enc = { class_type: 'VAEEncodeForInpaint', inputs: { pixels, vae: L.vae, mask, grow_mask_by: 8 } };
    g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: L.clip } };
    g.neg = { class_type: 'CLIPTextEncode', inputs: { text: m.family === 'flux' ? '' : neg, clip: L.clip } };
    g.ks = { class_type: 'KSampler', inputs: { model: L.model, seed: seed(p.seed), steps: Math.max(p.steps || q[1], m.family === 'flux' ? 4 : 1), cfg: s.cfg,
      sampler_name: s.sampler_name, scheduler: s.scheduler, positive: ['pos', 0], negative: ['neg', 0], latent_image: ['enc', 0], denoise: 1 } };
    g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: L.vae } };
    g.save = { class_type: 'SaveImage', inputs: { images: ['dec', 0], filename_prefix: p.outpaint ? 'IBRA/outpaint' : 'IBRA/inpaint' } };
    return { graph: g, meta: { seed: g.ks.inputs.seed } };
  }

  function removeBg(p) {
    return { graph: {
      img: { class_type: 'LoadImage', inputs: { image: p.image } },
      rb: { class_type: 'IbraRemoveBackground', inputs: { image: ['img', 0] } },
      save: { class_type: 'SaveImage', inputs: { images: ['rb', 0], filename_prefix: 'IBRA/nobg' } }
    }, meta: {} };
  }

  function upscale(p) {
    const g = {
      img: { class_type: 'LoadImage', inputs: { image: p.image } },
      um: { class_type: 'UpscaleModelLoader', inputs: { model_name: p.upscaleModel } },
      up: { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['um', 0], image: ['img', 0] } }
    };
    let out = ['up', 0];
    if (p.factor === 2) { g.half = { class_type: 'ImageScaleBy', inputs: { image: out, upscale_method: 'lanczos', scale_by: 0.5 } }; out = ['half', 0]; }
    g.save = { class_type: 'SaveImage', inputs: { images: out, filename_prefix: 'IBRA/upscale' } };
    return { graph: g, meta: {} };
  }

  // ---------------------------------------------------------------- فيديو
  const MOTIONS = {
    none: { label: 'تلقائي', en: '' },
    gentle: { label: 'حركة خفيفة', en: 'subtle gentle natural motion' },
    zoomin: { label: 'الكاميرا تقرّب', en: 'camera slowly zooms in, dolly in' },
    zoomout: { label: 'الكاميرا تبعّد', en: 'camera slowly zooms out, dolly out' },
    panleft: { label: 'الكاميرا لليسار', en: 'camera pans to the left' },
    panright: { label: 'الكاميرا لليمين', en: 'camera pans to the right' },
    up: { label: 'الكاميرا لفوق', en: 'camera tilts up, crane up' },
    orbit: { label: 'دوران حول العنصر', en: 'camera orbits around the subject, 360 rotation' },
    walk: { label: 'العنصر يمشي/يتحرك', en: 'the subject moves forward naturally' },
    wind: { label: 'هواء وشعر يتحرك', en: 'hair and clothes blowing in the wind' },
    fast: { label: 'حركة سريعة وأكشن', en: 'fast dynamic action, energetic motion' }
  };
  const VIDEO_NEG = 'static, still image, frozen, low quality, blurry, distorted, watermark, text, deformed, ugly, jitter, flicker';
  const SPEEDS = { slow: { label: 'بطيء', mul: 0.75 }, normal: { label: 'عادي', mul: 1 }, fast: { label: 'سريع', mul: 1.35 } };

  const VIDEO_RES = {
    wan: { square: [480, 480], story: [480, 832], post: [480, 608], wide: [832, 480] },
    wanfun: { square: [480, 480], story: [480, 832], post: [480, 608], wide: [832, 480] },
    ltx: { square: [512, 512], story: [480, 768], post: [512, 640], wide: [768, 480] },
    animatediff: { square: [512, 512], story: [432, 768], post: [512, 640], wide: [768, 432] }
  };
  const FPS = { wan: 16, wanfun: 16, ltx: 24, animatediff: 8 };

  function frameCount(family, seconds) {
    const fps = FPS[family];
    let n = Math.round(seconds * fps);
    if (family === 'wan' || family === 'wanfun') n = Math.floor(n / 4) * 4 + 1;      // 4k+1
    else if (family === 'ltx') n = Math.floor(n / 8) * 8 + 1;                           // 8k+1
    else n = Math.max(8, n);
    return n;
  }

  function videoSave(g, imgs, fps) {
    g.save = { class_type: 'VHS_VideoCombine', inputs: { images: imgs, frame_rate: fps, loop_count: 0, filename_prefix: 'IBRA/video',
      format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 19, save_metadata: true, trim_to_audio: false, pingpong: false, save_output: true } };
  }

  function video(p, m) {
    const fam = m.family;
    const g = {};
    const [w, h] = p.width ? [p.width, p.height] : VIDEO_RES[fam][p.ratio || 'wide'];
    const len = p.frames || frameCount(fam, p.seconds || 3);
    const fps = Math.round(FPS[fam] * (SPEEDS[p.speed] || SPEEDS.normal).mul);
    const motion = (MOTIONS[p.motion] || MOTIONS.none).en;
    const st = STYLES[p.style] || STYLES.none;
    const pos = [p.promptEn || p.prompt, motion, st.pos].filter(Boolean).join(', ');
    const neg = [p.negative, VIDEO_NEG].filter(Boolean).join(', ');
    const sd = seed(p.seed);
    const fast = p.quality === 'fast';

    if (fam === 'wan' || fam === 'wanfun') {
      g.unet = { class_type: 'UNETLoader', inputs: { unet_name: m.files.unet, weight_dtype: 'default' } };
      g.te = { class_type: 'CLIPLoader', inputs: { clip_name: m.files.te, type: 'wan' } };
      g.vae = { class_type: 'VAELoader', inputs: { vae_name: m.files.vae } };
      g.ms = { class_type: 'ModelSamplingSD3', inputs: { model: ['unet', 0], shift: 8 } };
      g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: ['te', 0] } };
      g.neg = { class_type: 'CLIPTextEncode', inputs: { text: neg, clip: ['te', 0] } };
      let positive = ['pos', 0], negative = ['neg', 0], latent;
      if (fam === 'wanfun') {
        g.cv = { class_type: 'CLIPVisionLoader', inputs: { clip_name: m.files.clipvision } };
        g.img = { class_type: 'LoadImage', inputs: { image: p.image } };
        g.cve = { class_type: 'CLIPVisionEncode', inputs: { clip_vision: ['cv', 0], image: ['img', 0], crop: 'none' } };
        g.i2v = { class_type: 'WanFunInpaintToVideo', inputs: { positive, negative, vae: ['vae', 0], width: w, height: h, length: len, batch_size: 1,
          clip_vision_output: ['cve', 0], start_image: ['img', 0] } };
        positive = ['i2v', 0]; negative = ['i2v', 1]; latent = ['i2v', 2];
      } else {
        g.lat = { class_type: 'EmptyHunyuanLatentVideo', inputs: { width: w, height: h, length: len, batch_size: 1 } };
        latent = ['lat', 0];
      }
      g.ks = { class_type: 'KSampler', inputs: { model: ['ms', 0], seed: sd, steps: fast ? 15 : (p.quality === 'high' ? 30 : 22), cfg: 6,
        sampler_name: 'uni_pc', scheduler: 'simple', positive, negative, latent_image: latent, denoise: 1 } };
      g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: ['vae', 0] } };
      videoSave(g, ['dec', 0], fps);
    } else if (fam === 'ltx') {
      g.ckpt = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: m.files.ckpt } };
      g.te = { class_type: 'CLIPLoader', inputs: { clip_name: m.files.te, type: 'ltxv' } };
      g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: ['te', 0] } };
      g.neg = { class_type: 'CLIPTextEncode', inputs: { text: neg, clip: ['te', 0] } };
      let positive = ['pos', 0], negative = ['neg', 0], latent;
      if (p.image) {
        g.img = { class_type: 'LoadImage', inputs: { image: p.image } };
        g.i2v = { class_type: 'LTXVImgToVideo', inputs: { positive, negative, vae: ['ckpt', 2], image: ['img', 0], width: w, height: h, length: len, batch_size: 1, strength: 1 } };
        positive = ['i2v', 0]; negative = ['i2v', 1]; latent = ['i2v', 2];
      } else {
        g.lat = { class_type: 'EmptyLTXVLatentVideo', inputs: { width: w, height: h, length: len, batch_size: 1 } };
        latent = ['lat', 0];
      }
      g.cond = { class_type: 'LTXVConditioning', inputs: { positive, negative, frame_rate: FPS.ltx } };
      g.ks = { class_type: 'KSampler', inputs: { model: ['ckpt', 0], seed: sd, steps: fast ? 6 : (p.quality === 'high' ? 12 : 8), cfg: 1,
        sampler_name: 'euler_ancestral', scheduler: 'simple', positive: ['cond', 0], negative: ['cond', 1], latent_image: latent, denoise: 1 } };
      g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: ['ckpt', 2] } };
      videoSave(g, ['dec', 0], fps);
    } else if (fam === 'animatediff') {
      g.ckpt = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: m.files.ckpt } };
      g.ctx = { class_type: 'ADE_StandardStaticContextOptions', inputs: { context_length: 16, context_overlap: 4 } };
      g.ad = { class_type: 'ADE_AnimateDiffLoaderGen1', inputs: { model: ['ckpt', 0], model_name: m.files.motion, beta_schedule: 'autoselect', context_options: ['ctx', 0] } };
      g.pos = { class_type: 'CLIPTextEncode', inputs: { text: pos, clip: ['ckpt', 1] } };
      g.neg = { class_type: 'CLIPTextEncode', inputs: { text: neg + ', ' + BASE_NEG, clip: ['ckpt', 1] } };
      g.lat = { class_type: 'EmptyLatentImage', inputs: { width: w, height: h, batch_size: len } };
      g.ks = { class_type: 'KSampler', inputs: { model: ['ad', 0], seed: sd, steps: fast ? 14 : 22, cfg: 7, sampler_name: 'euler_ancestral',
        scheduler: 'normal', positive: ['pos', 0], negative: ['neg', 0], latent_image: ['lat', 0], denoise: 1 } };
      g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: ['ckpt', 2] } };
      videoSave(g, ['dec', 0], fps);
    }
    return { graph: g, meta: { width: w, height: h, frames: len, fps, seed: sd } };
  }

  const API = { STYLES, RATIOS, RATIO_LABELS, MOTIONS, SPEEDS, VIDEO_RES, FPS, dims, frameCount, txt2img, img2img, inpaint, removeBg, upscale, video };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.IbraWF = API;
})(typeof window !== 'undefined' ? window : globalThis);

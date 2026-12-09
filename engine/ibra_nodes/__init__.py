"""
IBRA AI STUDIO — إضافة خاصة لمحرك ComfyUI
برمجة وتطوير ابراهيم الخزرجي

تضيف:
  - عقدة IbraRemoveBackground (إزالة الخلفية محلياً بنموذج ISNet عبر onnxruntime)
  - مسارات API:
      GET  /ibra/status      معلومات كارت الشاشة والذاكرة
      POST /ibra/translate   ترجمة عربي ← إنكليزي محلياً (opus-mt-ar-en)
      POST /ibra/lastframe   استخراج آخر لقطة من فيديو (لتطويل الفيديو)
      POST /ibra/concat      وصل أكثر من مقطع فيديو
      POST /ibra/convert     تحويل فيديو إلى GIF / MP4 / WEBM
"""
import os
import re
import json
import shutil
import logging
import subprocess
import threading
import uuid

import numpy as np
import torch
from aiohttp import web

import folder_paths
from server import PromptServer

log = logging.getLogger("ibra")


def _models_root():
    root = os.environ.get("IBRA_MODELS_DIR")
    if root and os.path.isdir(root):
        return root
    return folder_paths.models_dir


def _ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg") or "ffmpeg"


def _run(cmd):
    kw = {}
    if os.name == "nt":
        kw["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw)
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", "ignore")[-1500:])
    return p


def _safe_output_path(path):
    """لا نسمح إلا بملفات داخل مجلد النتائج أو الإدخال."""
    real = os.path.realpath(path)
    allowed = [os.path.realpath(folder_paths.get_output_directory()),
               os.path.realpath(folder_paths.get_input_directory())]
    for a in allowed:
        if real == a or real.startswith(a + os.sep):
            return real
    raise ValueError("المسار خارج مجلد النتائج")


# ------------------------------------------------------------------ الترجمة
_tr_lock = threading.Lock()
_tr = {"model": None, "tok": None}
_AR = re.compile(r"[؀-ۿ]")


def _translate(text):
    if not _AR.search(text or ""):
        return text, False
    d = os.path.join(_models_root(), "ibra_translate", "opus-mt-ar-en")
    if not os.path.isfile(os.path.join(d, "config.json")):
        raise FileNotFoundError("نموذج الترجمة غير منزّل")
    with _tr_lock:
        if _tr["model"] is None:
            from transformers import MarianMTModel, MarianTokenizer
            _tr["tok"] = MarianTokenizer.from_pretrained(d)
            _tr["model"] = MarianMTModel.from_pretrained(d).to("cpu").eval()
        tok, model = _tr["tok"], _tr["model"]
        # نترجم كل سطر/جملة لوحدها حتى ما تضيع التفاصيل
        parts = [p.strip() for p in re.split(r"[\n،,.؛!؟?]+", text) if p.strip()]
        out = []
        with torch.no_grad():
            for i in range(0, len(parts), 8):
                chunk = parts[i:i + 8]
                enc = tok(chunk, return_tensors="pt", padding=True, truncation=True, max_length=256)
                gen = model.generate(**enc, max_new_tokens=200, num_beams=3)
                out += tok.batch_decode(gen, skip_special_tokens=True)
        return ", ".join(o.strip().rstrip(".") for o in out if o.strip()), True


# ------------------------------------------------------------- إزالة الخلفية
_bg = {"sess": None, "name": None}


def _bg_session():
    import onnxruntime as ort
    d = os.path.join(_models_root(), "ibra_rembg")
    for name in ("isnet-general-use.onnx", "u2net.onnx"):
        p = os.path.join(d, name)
        if os.path.isfile(p):
            if _bg["name"] != p:
                prov = [x for x in ("CUDAExecutionProvider", "CPUExecutionProvider")
                        if x in ort.get_available_providers()]
                try:
                    _bg["sess"] = ort.InferenceSession(p, providers=prov)
                except Exception:
                    _bg["sess"] = ort.InferenceSession(p, providers=["CPUExecutionProvider"])
                _bg["name"] = p
            return _bg["sess"], name
    raise FileNotFoundError("نموذج إزالة الخلفية غير منزّل — نزّله من مدير النماذج")


class IbraRemoveBackground:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("IMAGE",)}}

    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("rgba", "mask")
    FUNCTION = "run"
    CATEGORY = "IBRA"

    def run(self, image):
        from PIL import Image
        sess, name = _bg_session()
        size = 1024 if name.startswith("isnet") else 320
        if name.startswith("isnet"):
            mean, std = np.array([0.5, 0.5, 0.5]), np.array([1.0, 1.0, 1.0])
        else:
            mean, std = np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225])
        outs, masks = [], []
        for img in image:
            arr = (img.cpu().numpy()[..., :3] * 255).clip(0, 255).astype(np.uint8)
            h, w = arr.shape[:2]
            pil = Image.fromarray(arr).convert("RGB")
            x = np.asarray(pil.resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
            x = x / max(np.max(x), 1e-6)
            x = (x - mean) / std
            x = x.transpose(2, 0, 1)[None].astype(np.float32)
            pred = sess.run(None, {sess.get_inputs()[0].name: x})[0][:, 0]
            pred = pred[0]
            mi, ma = pred.min(), pred.max()
            pred = (pred - mi) / max(ma - mi, 1e-6)
            m = Image.fromarray((pred * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
            m = np.asarray(m, dtype=np.float32) / 255.0
            rgba = np.concatenate([arr.astype(np.float32) / 255.0, m[..., None]], axis=2)
            outs.append(torch.from_numpy(rgba))
            masks.append(torch.from_numpy(m))
        return (torch.stack(outs), torch.stack(masks))


NODE_CLASS_MAPPINGS = {"IbraRemoveBackground": IbraRemoveBackground}
NODE_DISPLAY_NAME_MAPPINGS = {"IbraRemoveBackground": "IBRA إزالة الخلفية"}


# ------------------------------------------------------------------ المسارات
routes = PromptServer.instance.routes


def _err(e, status=500):
    return web.json_response({"ok": False, "error": str(e)}, status=status)


@routes.get("/ibra/status")
async def ibra_status(request):
    info = {"ok": True, "cuda": torch.cuda.is_available(), "torch": torch.__version__}
    try:
        import comfy.model_management as mm
        dev = mm.get_torch_device()
        info["device"] = mm.get_torch_device_name(dev)
        info["vram_total"] = mm.get_total_memory(dev)
        info["vram_free"] = mm.get_free_memory(dev)
        info["vram_state"] = mm.vram_state.name
    except Exception as e:
        info["device_error"] = str(e)
    return web.json_response(info)


@routes.post("/ibra/translate")
async def ibra_translate(request):
    try:
        data = await request.json()
        text = str(data.get("text", ""))[:4000]
        loop = request.app.loop if hasattr(request.app, "loop") else None
        import asyncio
        res, done = await asyncio.get_running_loop().run_in_executor(None, _translate, text)
        return web.json_response({"ok": True, "text": res, "translated": done})
    except FileNotFoundError as e:
        return _err(e, 404)
    except Exception as e:
        log.exception("translate")
        return _err(e)


@routes.post("/ibra/lastframe")
async def ibra_lastframe(request):
    try:
        data = await request.json()
        src = _safe_output_path(data["path"])
        name = "ibra_last_%s.png" % uuid.uuid4().hex[:10]
        dst = os.path.join(folder_paths.get_input_directory(), name)
        import asyncio
        await asyncio.get_running_loop().run_in_executor(
            None, _run, [_ffmpeg(), "-y", "-sseof", "-0.25", "-i", src, "-update", "1", "-frames:v", "1", dst])
        if not os.path.isfile(dst):
            await asyncio.get_running_loop().run_in_executor(
                None, _run, [_ffmpeg(), "-y", "-i", src, "-vf", "reverse", "-frames:v", "1", dst])
        return web.json_response({"ok": True, "name": name})
    except Exception as e:
        return _err(e)


def _concat(paths, out):
    ff = _ffmpeg()
    # نوحد القياس على أول مقطع حتى يشتغل الوصل حتى لو القياسات مختلفة
    probe = subprocess.run([ff, "-i", paths[0]], stderr=subprocess.PIPE, stdout=subprocess.PIPE,
                           **({"creationflags": 0x08000000} if os.name == "nt" else {}))
    m = re.search(r", (\d{2,5})x(\d{2,5})", probe.stderr.decode("utf-8", "ignore"))
    w, h = (int(m.group(1)), int(m.group(2))) if m else (832, 480)
    fr = re.search(r"(\d+(?:\.\d+)?) fps", probe.stderr.decode("utf-8", "ignore"))
    fps = fr.group(1) if fr else "16"
    cmd = [ff, "-y"]
    for p in paths:
        cmd += ["-i", p]
    filt = "".join("[%d:v]scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=%s[v%d];"
                   % (i, w, h, w, h, fps, i) for i in range(len(paths)))
    filt += "".join("[v%d]" % i for i in range(len(paths))) + "concat=n=%d:v=1:a=0[out]" % len(paths)
    cmd += ["-filter_complex", filt, "-map", "[out]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", out]
    _run(cmd)


@routes.post("/ibra/concat")
async def ibra_concat(request):
    try:
        data = await request.json()
        paths = [_safe_output_path(p) for p in data["paths"]]
        if len(paths) < 2:
            raise ValueError("اختار مقطعين أو أكثر")
        sub = os.path.join(folder_paths.get_output_directory(), "IBRA")
        os.makedirs(sub, exist_ok=True)
        out = os.path.join(sub, "joined_%s.mp4" % uuid.uuid4().hex[:8])
        import asyncio
        await asyncio.get_running_loop().run_in_executor(None, _concat, paths, out)
        return web.json_response({"ok": True, "path": out})
    except Exception as e:
        return _err(e)


@routes.post("/ibra/convert")
async def ibra_convert(request):
    try:
        data = await request.json()
        src = _safe_output_path(data["path"])
        fmt = data.get("format", "gif")
        out = data.get("out")
        if not out:
            raise ValueError("لا يوجد مسار حفظ")
        ff = _ffmpeg()
        if fmt == "gif":
            cmd = [ff, "-y", "-i", src, "-vf",
                   "fps=12,scale='min(640,iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse",
                   "-loop", "0", out]
        elif fmt == "webm":
            cmd = [ff, "-y", "-i", src, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", out]
        else:
            cmd = [ff, "-y", "-i", src, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", out]
        import asyncio
        await asyncio.get_running_loop().run_in_executor(None, _run, cmd)
        return web.json_response({"ok": True, "path": out})
    except Exception as e:
        return _err(e)


log.info("[IBRA] الإضافة جاهزة")

"""Run a Wan 2.1 VACE job on a local ComfyUI server (free; runs on this PC's GPU).

    python comfy_vace.py JOB.json      queue the job, wait for it, write JOB.result.json next to it
    python comfy_vace.py --check       is ComfyUI up, which GPU, are the model files in place

ComfyUI's address comes from RIPPEY_COMFY_URL (default http://127.0.0.1:8188). Nothing here downloads anything:
the model files (defaults below) must already be in ComfyUI's model folders.

JOB.json keys:
  prompt, negative?                 text (the default negative bans mouths, teeth and lips)
  width, height, length             length = 4n+1 frames; Wan runs at 16 fps
  steps, cfg, shift, seed           sampler settings (sampler? scheduler? default uni_pc / simple)
  strength                          how strongly the control video steers (1.0 = fully)
  control_video?                    a video in ComfyUI's input folder (depth/pose/edge guide, `length` frames);
                                    a still (.png/.jpg) for a one-frame job (length 1)
  control_mask?                     a video (or still) in the input folder; white = generate, black = keep the control
  reference_image?                  a still in the input folder for the look and the characters
  prefix                            output subfolder/prefix, e.g. "e1/full53_s42"
  unet?, clip?, vae?                model file names
  easycache?                        {"reuse_threshold": 0.2, "start_percent": 0.15, "end_percent": 0.95}: ComfyUI's
                                    built-in EasyCache reuses steps that change little (saved ~10% at 20 steps on a
                                    GTX 1660 Ti; a higher reuse_threshold saves more and loses more detail)
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

URL = os.environ.get("RIPPEY_COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
# The folders the studio's ComfyUI start script gives the server (--input-directory, --output-directory)
COMFY_DIR = Path(os.environ.get("RIPPEY_STUDIO_HOME", Path.home() / "RippeyStudio")) / "comfy"
INPUT_DIR, OUTPUT_DIR = COMFY_DIR / "input", COMFY_DIR / "output"
STILL = (".png", ".jpg", ".jpeg", ".webp")
MODELS = {"unet": ("diffusion_models", "wan2.1_vace_1.3B_fp16.safetensors"),
          "clip": ("text_encoders", "umt5_xxl_fp8_e4m3fn_scaled.safetensors"),
          "vae": ("vae", "wan_2.1_vae.safetensors")}
NEGATIVE = ("overexposed, static, blurry details, subtitles, text, watermark, artwork, painting, still image, "
            "overall gray, worst quality, low quality, JPEG compression artifacts, ugly, deformed, extra fingers, "
            "poorly drawn hands, mutated, disfigured, malformed limbs, fused fingers, messy background, "
            "mouth, teeth, lips")


def build(job):
    """The ComfyUI API workflow for one job (same nodes as ComfyUI's own Wan VACE template)."""
    model = {k: job.get(k, f) for k, (_, f) in MODELS.items()}
    wf = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": model["unet"], "weight_dtype": "default"}},
        "clip": {"class_type": "CLIPLoader", "inputs": {"clip_name": model["clip"], "type": "wan", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": model["vae"]}},
        "pos": {"class_type": "CLIPTextEncode", "inputs": {"text": job["prompt"], "clip": ["clip", 0]}},
        "neg": {"class_type": "CLIPTextEncode", "inputs": {"text": job.get("negative", NEGATIVE), "clip": ["clip", 0]}},
        "vace": {"class_type": "WanVaceToVideo",
                 "inputs": {"positive": ["pos", 0], "negative": ["neg", 0], "vae": ["vae", 0],
                            "width": job["width"], "height": job["height"], "length": job["length"],
                            "batch_size": 1, "strength": job.get("strength", 1.0)}},
        "shift": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["unet", 0], "shift": job.get("shift", 8.0)}},
        "sample": {"class_type": "KSampler",
                   "inputs": {"model": ["shift", 0], "seed": job.get("seed", 1), "steps": job["steps"],
                              "cfg": job.get("cfg", 5.0), "sampler_name": job.get("sampler", "uni_pc"),
                              "scheduler": job.get("scheduler", "simple"), "positive": ["vace", 0],
                              "negative": ["vace", 1], "latent_image": ["vace", 2], "denoise": 1.0}},
        "trim": {"class_type": "TrimVideoLatent", "inputs": {"samples": ["sample", 0], "trim_amount": ["vace", 3]}},
        "decode": {"class_type": "VAEDecode", "inputs": {"samples": ["trim", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["decode", 0], "filename_prefix": job["prefix"]}},
    }
    if job.get("easycache"):
        ec = {"reuse_threshold": 0.2, "start_percent": 0.15, "end_percent": 0.95, **job["easycache"]}
        wf["cache"] = {"class_type": "EasyCache", "inputs": {"model": ["shift", 0], "verbose": False, **ec}}
        wf["sample"]["inputs"]["model"] = ["cache", 0]
    if job.get("control_video"):
        wf["vace"]["inputs"]["control_video"] = frames(wf, "cv", job["control_video"])
    if job.get("control_mask"):
        wf["cm_mask"] = {"class_type": "ImageToMask", "inputs": {"image": frames(wf, "cm", job["control_mask"]),
                                                                 "channel": "red"}}
        wf["vace"]["inputs"]["control_masks"] = ["cm_mask", 0]
    if job.get("reference_image"):
        wf["ref"] = {"class_type": "LoadImage", "inputs": {"image": job["reference_image"]}}
        wf["vace"]["inputs"]["reference_image"] = ["ref", 0]
    return wf


def frames(wf, key, file):
    """Nodes that load a video's frames, or one still for a one-frame job; returns the IMAGE output."""
    if file.lower().endswith(STILL):
        wf[key] = {"class_type": "LoadImage", "inputs": {"image": file}}
    else:
        wf[key + "_load"] = {"class_type": "LoadVideo", "inputs": {"file": file}}
        wf[key] = {"class_type": "GetVideoComponents", "inputs": {"video": [key + "_load", 0]}}
    return [key, 0]


def call(path, data=None, timeout=60):
    req = urllib.request.Request(URL + path, data=None if data is None else json.dumps(data).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, e.read().decode(errors="replace")[:3000])
        raise


def check():
    try:
        st = call("/system_stats", timeout=5)
    except (urllib.error.URLError, OSError) as e:
        print(f"ComfyUI is not running at {URL} ({e})")
        return 1
    dev = (st.get("devices") or [{}])[0]
    print(f"ComfyUI {st.get('system', {}).get('comfyui_version', '?')} at {URL}")
    print(f"GPU {dev.get('name', '?')}: {dev.get('vram_free', 0) / 2**30:.1f} of {dev.get('vram_total', 0) / 2**30:.1f} GiB free")
    missing = 0
    for folder, name in MODELS.values():
        have = name in call(f"/models/{folder}", timeout=10)
        missing += not have
        print(f"  {'ok     ' if have else 'MISSING'} {folder}/{name}")
    return 1 if missing else 0


def run(job_path):
    job_path = Path(job_path)
    job = json.loads(job_path.read_text(encoding="utf-8"))
    r = call("/prompt", {"prompt": build(job), "client_id": str(uuid.uuid4())})
    pid = r["prompt_id"]
    started = time.strftime("%Y-%m-%dT%H:%M:%S")
    print("queued", pid, flush=True)
    t0 = time.time()
    while True:
        time.sleep(5)
        h = call(f"/history/{pid}")
        if pid in h:
            break
    item = h[pid]
    st = item.get("status", {})
    frames = [f"{im.get('subfolder', '')}/{im['filename']}".lstrip("/")
              for im in item.get("outputs", {}).get("save", {}).get("images", [])]
    errors = [m[1] for m in st.get("messages", []) if m[0] in ("execution_error", "execution_interrupted")]
    result = {"prompt_id": pid, "status": st.get("status_str"), "started": started,
              "seconds": round(time.time() - t0), "frames": frames, "errors": errors, "job": job}
    out = job_path.with_name(job_path.stem + ".result.json")
    out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    print(f"status {result['status']} in {result['seconds']} s, {len(frames)} frames -> {out}", flush=True)
    for e in errors:
        print("ERROR:", json.dumps(e)[:2000])
    return 0 if result["status"] == "success" and frames else 1


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    sys.exit(check() if sys.argv[1] == "--check" else run(sys.argv[1]))

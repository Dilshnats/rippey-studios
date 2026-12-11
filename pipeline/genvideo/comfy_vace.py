"""Run a Wan 2.1 VACE job on a ComfyUI server: the local one on this PC, or a remote one (a rented GPU).

    python comfy_vace.py JOB.json      queue the job, wait for it, write JOB.result.json next to it
    python comfy_vace.py --check [JOB.json]         is ComfyUI up, which GPU, are the (job's) model files in place
    python comfy_vace.py --fetch JOB.result.json    download a finished remote job's frames again

ComfyUI's address comes from RIPPEY_COMFY_URL (default http://127.0.0.1:8188). Any other host counts as remote:
the job's input files are uploaded from the studio's input folder first, and the finished frames are downloaded
into the studio's output folder (same names as a local run; an existing file is never overwritten). Nothing here
downloads models: the model files (defaults below) must already be in the server's model folders.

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
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

URL = os.environ.get("RIPPEY_COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
REMOTE = urllib.parse.urlparse(URL).hostname not in ("127.0.0.1", "localhost", "::1")
INPUT_KEYS = ("control_video", "control_mask", "reference_image")
UA = {"User-Agent": "rippey-studios/1.0"}  # Runpod's proxy (Cloudflare) refuses Python's default one (error 1010)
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
                                 headers={"Content-Type": "application/json", **UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, e.read().decode(errors="replace")[:3000])
        raise


def upload(path):
    """Copy one input file into a remote ComfyUI's input folder (its /upload/image route takes videos too)."""
    boundary = uuid.uuid4().hex
    body = b"".join([
        f'--{boundary}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'.encode(),
        f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{path.name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n".encode(),
        path.read_bytes(),
        f"\r\n--{boundary}--\r\n".encode()])
    req = urllib.request.Request(URL + "/upload/image", data=body,
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}", **UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        got = json.load(r)
    if got.get("name") != path.name or got.get("subfolder"):
        raise SystemExit(f"upload of {path.name} was stored as {got}")
    print(f"uploaded {path.name} ({path.stat().st_size // 1024} KB)", flush=True)


def download(frames, resume=False):
    """Fetch a remote job's frames into the studio's output folder, under the same names a local run would use.
    resume=True (--fetch) skips frames already here instead of refusing; nothing is ever overwritten."""
    dests = [OUTPUT_DIR / f for f in frames]
    clash = [str(d) for d in dests if d.exists()]
    if clash and not resume:
        raise SystemExit(f"not overwriting {len(clash)} existing frame(s), e.g. {clash[0]}; use a new prefix")
    for f, dest in zip(frames, dests):
        if dest.exists():
            continue
        sub, _, name = f.rpartition("/")
        q = urllib.parse.urlencode({"filename": name, "subfolder": sub, "type": "output"})
        with urllib.request.urlopen(urllib.request.Request(f"{URL}/view?{q}", headers=UA), timeout=300) as r:
            data = r.read()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    print(f"downloaded {len(frames)} frames into {dests[0].parent}" if frames else "no frames to download", flush=True)


def check(job_path=None):
    job = json.loads(Path(job_path).read_text(encoding="utf-8")) if job_path else {}
    try:
        st = call("/system_stats", timeout=15 if REMOTE else 5)
    except (urllib.error.URLError, OSError) as e:
        print(f"ComfyUI is not running at {URL} ({e})")
        return 1
    dev = (st.get("devices") or [{}])[0]
    print(f"ComfyUI {st.get('system', {}).get('comfyui_version', '?')} at {URL}{' (remote)' if REMOTE else ''}")
    print(f"GPU {dev.get('name', '?')}: {dev.get('vram_free', 0) / 2**30:.1f} of {dev.get('vram_total', 0) / 2**30:.1f} GiB free")
    missing = 0
    for key, (folder, default) in MODELS.items():
        name = job.get(key, default)
        have = name in call(f"/models/{folder}", timeout=10)
        missing += not have
        print(f"  {'ok     ' if have else 'MISSING'} {folder}/{name}")
    return 1 if missing else 0


def run(job_path):
    job_path = Path(job_path)
    job = json.loads(job_path.read_text(encoding="utf-8"))
    if REMOTE:
        prefix = OUTPUT_DIR / job["prefix"]
        if list(prefix.parent.glob(prefix.name + "_*")):
            raise SystemExit(f"frames named {job['prefix']}_* already exist in {prefix.parent}; use a new prefix")
        for key in INPUT_KEYS:
            if job.get(key):
                upload(INPUT_DIR / job[key])
    r = call("/prompt", {"prompt": build(job), "client_id": str(uuid.uuid4())})
    pid = r["prompt_id"]
    started = time.strftime("%Y-%m-%dT%H:%M:%S")
    print("queued", pid, flush=True)
    t0 = time.time()
    fails = 0
    while True:
        time.sleep(5)
        try:
            h = call(f"/history/{pid}")
            fails = 0
        except (urllib.error.URLError, OSError, ValueError) as e:  # a remote proxy can drop a poll; the job runs on
            fails += 1
            print("poll failed, retrying:", e, flush=True)
            if fails >= 60:
                raise SystemExit(f"ComfyUI at {URL} has not answered for 5 minutes; job {pid} may still be running")
            continue
        if pid in h:
            break
    item = h[pid]
    st = item.get("status", {})
    frames = [f"{im.get('subfolder', '')}/{im['filename']}".lstrip("/")
              for im in item.get("outputs", {}).get("save", {}).get("images", [])]
    errors = [m[1] for m in st.get("messages", []) if m[0] in ("execution_error", "execution_interrupted")]
    result = {"prompt_id": pid, "status": st.get("status_str"), "started": started,
              "seconds": round(time.time() - t0), "frames": frames, "errors": errors, "job": job}
    if REMOTE:
        result["server"] = "remote"
    out = job_path.with_name(job_path.stem + ".result.json")
    out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    if REMOTE and frames:
        download(frames)  # if this fails, `comfy_vace.py --fetch JOB.result.json` tries again
    print(f"status {result['status']} in {result['seconds']} s, {len(frames)} frames -> {out}", flush=True)
    for e in errors:
        print("ERROR:", json.dumps(e)[:2000])
    return 0 if result["status"] == "success" and frames else 1


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--fetch":
        download(json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))["frames"], resume=True)
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[1] == "--check":
        sys.exit(check(sys.argv[2]))
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    sys.exit(check() if sys.argv[1] == "--check" else run(sys.argv[1]))

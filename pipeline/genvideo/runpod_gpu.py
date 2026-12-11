"""A rented GPU for genvideo: Runpod pods through Runpod's official hosted MCP server (https://mcp.runpod.io/).

    python runpod_gpu.py status                 pods on the account: GPU, $/hour, hours so far, ComfyUI address
    python runpod_gpu.py rent --price 0.59      rent an A40 (48 GB) with Runpod's official "ComfyUI - CUDA 12.8" template
                                                (30 GB system disk + 70 GB /workspace, only ComfyUI's port open). Refuses
                                                unless --price is the live $/hour: pass the price the owner said yes to.
    python runpod_gpu.py models POD_ID          put Wan 2.1 VACE 14B + its text encoder + VAE on the pod (~42 GB from
                                                Comfy-Org's Hugging Face repo, each checked against its SHA-256)
    python runpod_gpu.py delete POD_ID          delete the pod: its GPU and disk billing stop, everything on it is gone

Then render with comfy_vace.py: RIPPEY_COMFY_URL=https://POD_ID-8188.proxy.runpod.net and "unet":
"wan2.1_vace_14B_fp16.safetensors" in the job. The API key comes from RUNPOD_API_KEY (Windows: the user environment)
and is never printed or stored. A pod bills from the moment it is created until it is deleted (a stopped pod still
bills its disk), so rent only with the owner's yes to the price, and delete it when the frames are home. The ComfyUI
address is public and has no password: never commit it.
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

MCP_URL = "https://mcp.runpod.io/"
UA = {"User-Agent": "rippey-studios/1.0"}  # Runpod's Cloudflare front refuses Python's default one (error 1010)
TEMPLATE = "cw3nka7d08"  # Runpod's official "ComfyUI - CUDA 12.8" (runpod/comfyui image, ComfyUI auto-starts on 8188)
MODELS_DIR = "/workspace/runpod-slim/ComfyUI/models"
HF_REPO = "Comfy-Org/Wan-2.1"
FILES = [  # (folder, file, SHA-256 published by Hugging Face for that file)
    ("vae", "wan_2.1_vae.safetensors", "2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b"),
    ("text_encoders", "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
     "c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68"),
    ("diffusion_models", "wan2.1_vace_14B_fp16.safetensors",
     "f202a5c59b8a91ada1862c46a038214f1f7f216c61ec8350d25f69b919da4307"),
]


def api_key():
    key = os.environ.get("RUNPOD_API_KEY")
    if not key and sys.platform == "win32":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
                key = winreg.QueryValueEx(k, "RUNPOD_API_KEY")[0]
        except OSError:
            pass
    if not key:
        raise SystemExit("RUNPOD_API_KEY is not set")
    return key


class Runpod:
    """A minimal MCP client (JSON-RPC over streamable HTTP) for Runpod's hosted server."""

    def __init__(self):
        self.headers = {"Authorization": f"Bearer {api_key()}", "Content-Type": "application/json",
                        "Accept": "application/json, text/event-stream", **UA}
        self.session, self.next_id = None, 1
        self._rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                 "clientInfo": {"name": "rippey-studios", "version": "1.0"}})
        self._rpc("notifications/initialized", notify=True)

    def _rpc(self, method, params=None, notify=False):
        msg = {"jsonrpc": "2.0", "method": method, **({"params": params} if params is not None else {})}
        if not notify:
            msg["id"] = self.next_id
            self.next_id += 1
        headers = dict(self.headers, **({"mcp-session-id": self.session} if self.session else {}))
        req = urllib.request.Request(MCP_URL, data=json.dumps(msg).encode(), headers=headers)
        with urllib.request.urlopen(req, timeout=120) as r:
            self.session = r.headers.get("mcp-session-id") or self.session
            text = r.read().decode("utf-8", "replace").strip()
        if notify or not text:
            return None
        if text.startswith("{"):
            return json.loads(text)
        for line in reversed([ln[5:].strip() for ln in text.splitlines() if ln.startswith("data:")]):
            try:
                j = json.loads(line)
            except ValueError:
                continue
            if "result" in j or "error" in j:
                return j
        return None

    def tool(self, name, **args):
        r = self._rpc("tools/call", {"name": name, "arguments": args}) or {}
        res = r.get("result")
        if res is None:
            raise RuntimeError(f"{name}: {json.dumps(r.get('error', r))[:500]}")
        data = res.get("structuredContent")
        if data is None:
            text = "\n".join(c.get("text", "") for c in res.get("content", []) if c.get("type") == "text")
            try:
                data = json.loads(text)
            except ValueError:
                data = text
        if res.get("isError"):
            raise RuntimeError(f"{name}: {str(data)[:500]}")
        return data

    def sh(self, pod, script, timeout=20, tries=12):
        """Run a shell command in the pod (exec-pod); retries while the container is still starting."""
        for attempt in range(tries):
            try:
                return self.tool("exec-pod", id=pod, body={"command": ["sh", "-c", script], "timeoutSeconds": timeout})
            except RuntimeError as e:
                if attempt + 1 < tries and any(s in str(e) for s in ("409", "starting", "503")):
                    time.sleep(10)
                    continue
                raise


def comfy_url(pod):
    return f"https://{pod}-8188.proxy.runpod.net"


def hours_since(iso):
    t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return (datetime.now(timezone.utc) - t).total_seconds() / 3600


def pods_of(data):
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for v in data.values():
            if isinstance(v, list):
                return v
    return []


def status(rp):
    bal = rp.tool("get-balance")
    print(f"balance ${bal.get('balanceAmount', 0):.2f} ({bal.get('billingMode', '?')})")
    pods = pods_of(rp.tool("list-pods"))
    if not pods:
        print("no pods: nothing is billing")
    for p in pods:
        h = hours_since(p["createdAt"]) if p.get("createdAt") else 0
        gpu = (p.get("gpu") or {}).get("id", "CPU")
        print(f"{p['id']}  {p.get('name')}  {p.get('status')}  {gpu}  ${p.get('cost', 0):.2f}/h  "
              f"{h:.2f} h so far (~${h * p.get('cost', 0):.2f})")
        if "8188/http" in (p.get("ports") or []):
            print(f"  ComfyUI: {comfy_url(p['id'])}  (public, no password)")


def rent(rp, price, gpu, volume):
    live = rp.tool("get-gpu-type", id=gpu)["price"]["secure"]
    if abs(live - price) > 1e-9:
        raise SystemExit(f"{gpu} is ${live:.2f}/h on Secure Cloud now, not ${price:.2f}: ask again at that price")
    pod = rp.tool("create-pod", body={
        "name": "rippey-vace14b", "templateId": TEMPLATE, "cloud": "SECURE",
        "gpu": {"id": gpu, "count": 1, "minCudaVersion": "12.8"},  # the image is CUDA 12.8; newer hosts run it too
        "disk": 30, "mounts": {"persistent": {"size": volume, "path": "/workspace"}},
        "ports": ["8188/http"], "startJupyter": False, "startSsh": False})
    print(f"rented {pod['id']} ({gpu}, ${pod.get('cost', live):.2f}/h, {pod.get('dataCenterId')}): BILLING HAS STARTED")
    print(f"ComfyUI (public, no password): {comfy_url(pod['id'])}")
    print(f"when done: python runpod_gpu.py delete {pod['id']}")
    for _ in range(60):  # first boot copies ComfyUI into /workspace; the proxy answers 404, then 502, then 200
        try:
            with urllib.request.urlopen(urllib.request.Request(comfy_url(pod["id"]) + "/system_stats", headers=UA),
                                        timeout=15) as r:
                if r.status == 200:
                    print("ComfyUI is up")
                    return
        except (urllib.error.URLError, OSError):
            pass
        time.sleep(10)
    print("ComfyUI did not answer within 10 minutes: check the pod with `status`")


def models(rp, pod):
    lines = [f"M={MODELS_DIR}",
             "export HF_HOME=/workspace/.hf HF_XET_HIGH_PERFORMANCE=1 HF_XET_CHUNK_CACHE_SIZE_BYTES=0 "
             "HF_HUB_DISABLE_PROGRESS_BARS=1",
             "until [ -d $M/diffusion_models ]; do sleep 5; done"]
    for folder, name, sha in FILES:
        part = f"/workspace/.hfdl/split_files/{folder}/{name}"
        lines.append(
            f'if [ -f $M/{folder}/{name} ]; then echo "HAVE {name}"; '
            f'elif python3 -c "from huggingface_hub import hf_hub_download as d; '
            f"d('{HF_REPO}', 'split_files/{folder}/{name}', local_dir='/workspace/.hfdl')\" "
            f'&& echo "{sha}  {part}" | sha256sum -c - >/dev/null 2>&1 && mv {part} $M/{folder}/{name}; '
            f'then echo "OK {name}"; else echo "FAIL {name}"; rm -f {part}; fi')
    lines += ["rm -rf /workspace/.hfdl /workspace/.hf", "echo ALLDONE"]
    script = base64.b64encode("\n".join(lines).encode()).decode()
    rp.sh(pod, f"echo {script} | base64 -d > /workspace/rs_models.sh && "
               "nohup sh /workspace/rs_models.sh > /workspace/rs_models.log 2>&1 &")
    print("downloading on the pod (a few minutes)...", flush=True)
    t0 = time.time()
    while time.time() - t0 < 3600:
        time.sleep(20)
        log = rp.sh(pod, "cat /workspace/rs_models.log 2>/dev/null").get("stdout", "")
        if "ALLDONE" in log:
            print(log.replace("ALLDONE", "").strip())
            print(f"done in {round(time.time() - t0)} s")
            return 0 if "FAIL" not in log else 1
    print("still downloading after an hour: check /workspace/rs_models.log on the pod")
    return 1


def delete(rp, pod):
    p = rp.tool("get-pod", id=pod)
    print(f"deleting {p['id']} ({p.get('name')}, {(p.get('gpu') or {}).get('id', 'CPU')}, ${p.get('cost', 0):.2f}/h)")
    rp.tool("delete-pod", id=pod)
    left = [x["id"] for x in pods_of(rp.tool("list-pods"))]
    print("deleted: its billing has stopped" if pod not in left else "STILL LISTED: check the Runpod console")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status")
    r = sub.add_parser("rent")
    r.add_argument("--price", type=float, required=True, help="the $/hour the owner approved")
    r.add_argument("--gpu", default="NVIDIA A40")
    r.add_argument("--volume", type=int, default=70, help="GB at /workspace (the models need ~42)")
    for name in ("models", "delete"):
        sub.add_parser(name).add_argument("pod")
    a = ap.parse_args()
    rp = Runpod()
    if a.cmd == "status":
        status(rp)
    elif a.cmd == "rent":
        rent(rp, a.price, a.gpu, a.volume)
    elif a.cmd == "models":
        sys.exit(models(rp, a.pod))
    else:
        delete(rp, a.pod)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Generate WebP/AVIF width variants for R2 originals and upload them to lot-ly-images.
Uses the public img.lot-ly.com origin to read, and the Cloudflare API to write.
Does not print secrets. Image Resizing is not used (it bills unique transforms).
"""
import io, json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from PIL import Image

ACC = "fcc1a7f0138fc7c918865da9bf321229"
BUCKET = "lot-ly-images"
ORIGIN = "https://img.lot-ly.com"
WIDTHS = [320, 400, 640, 960, 1280]
FORMATS = (("webp", "WEBP", {"quality": 76, "method": 4}), ("avif", "AVIF", {"quality": 50}))
SKIP_PREFIX = ("_snap/", "__")

def token():
    t = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not t:
        sys.exit("CLOUDFLARE_API_TOKEN is not set")
    return t

def list_keys(tok):
    keys, cursor = [], None
    while True:
        url = f"https://api.cloudflare.com/client/v4/accounts/{ACC}/r2/buckets/{BUCKET}/objects?per_page=1000"
        if cursor:
            url += "&cursor=" + urllib.parse.quote(cursor)
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + tok})
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
        for obj in d.get("result") or []:
            keys.append(obj["key"] if isinstance(obj, dict) else str(obj))
        info = d.get("result_info") or {}
        cursor = info.get("cursor") or (info.get("cursors") or {}).get("next")
        if not cursor or not d.get("result"):
            break
    return keys

def put(tok, key, data, ctype):
    url = f"https://api.cloudflare.com/client/v4/accounts/{ACC}/r2/buckets/{BUCKET}/objects/{urllib.parse.quote(key, safe='')}"
    req = urllib.request.Request(url, data=data, method="PUT", headers={
        "Authorization": "Bearer " + tok,
        "Content-Type": ctype,
        "Cache-Control": "public, max-age=31536000, immutable",
    })
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status

def process(tok, key, existing):
    if any(key.startswith(p) for p in SKIP_PREFIX) or "__w" in key:
        return "skip"
    try:
        api = f"https://api.cloudflare.com/client/v4/accounts/{ACC}/r2/buckets/{BUCKET}/objects/{urllib.parse.quote(key, safe='')}"
        req = urllib.request.Request(api, headers={"Authorization": "Bearer " + tok})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
        if len(raw) < 1024:
            return f"tiny-file {len(raw)}b"
    except Exception as e:
        return f"get-fail {e}"
    try:
        im = Image.open(io.BytesIO(raw))
        im = im.convert("RGB")
    except Exception as e:
        return f"decode-fail {e}"
    w = im.width
    made = 0
    for tw in WIDTHS:
        if tw > w + 16:
            continue
        frame = im if tw >= w else im.resize((tw, max(1, round(im.height * tw / w))), Image.Resampling.LANCZOS)
        for ext, fmt, opts in FORMATS:
            out_key = f"{key}__w{tw}.{ext}"
            if out_key in existing:
                continue
            buf = io.BytesIO()
            frame.save(buf, format=fmt, **opts)
            put(tok, out_key, buf.getvalue(), f"image/{ext}")
            made += 1
    return f"ok {w}x{im.height} +{made}"

def main():
    tok = token()
    keys = list_keys(tok)
    existing = set(keys)
    origs = [k for k in keys if "__w" not in k and not any(k.startswith(p) for p in SKIP_PREFIX)]
    print(f"r2 keys={len(keys)} originals={len(origs)}", flush=True)
    ok = fail = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(process, tok, k, existing): k for k in origs}
        for i, fut in enumerate(as_completed(futs), 1):
            k = futs[fut]
            try:
                msg = fut.result()
                ok += 1
            except Exception as e:
                msg = f"ERR {e}"
                fail += 1
            if i % 10 == 0 or not msg.startswith("ok") or fail:
                print(f"{i}/{len(origs)} {k} {msg}", flush=True)
    print(f"done ok={ok} fail={fail}", flush=True)
    return 0 if fail == 0 else 1

if __name__ == "__main__":
    sys.exit(main())

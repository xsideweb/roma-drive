"""Скачивает CC0-ассеты (Poly Haven, ambientCG) и готовит их для сцены:
  - env_*.hdr   1K HDRI без солнца (для IBL, запекания и трассировки), повёрнутая под машину
  - bg_*.jpg    фон 4K (sRGB, яркость / BG_SCALE)
  - envs.json   направление и энергия солнца, масштаб фона
  - tex/*       карты нормалей / шероховатости материалов
"""
import io, json, os, subprocess, sys, urllib.request, zipfile
import numpy as np
from PIL import Image

try:
    import cv2
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "opencv-python-headless"])
    import cv2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache")
OUT = os.path.join(ROOT, "public", "assets")
os.makedirs(CACHE, exist_ok=True)
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0"}


def dl(url, name):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        print("download", url)
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()
        open(p, "wb").write(data)
    return p


# --- HDRI ---------------------------------------------------------------
# sunAz: желаемый азимут солнца (0 = прямо по курсу, + вправо), None = просто сдвиг shift
ENVS = {
    "day": dict(id="wide_street_01", sunAz=52, bg=8.0),
    "sunset": dict(id="zwartkops_straight_sunset", sunAz=-38, bg=8.0),
    "night": dict(id="shanghai_bund", sunAz=None, shift=0.0, bg=4.0),
}
meta = {}
for key, e in ENVS.items():
    f = dl(f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{e['id']}_4k.hdr", e["id"] + "_4k.hdr")
    im = cv2.imread(f, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[:, :, ::-1].astype(np.float32)
    H, W, _ = im.shape
    lum = im @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # three: u = atan2(z, x) / 2pi + 0.5  ->  направление -Z (вперёд) это u = 0.25
    theta = (np.arange(H) + 0.5) / H * np.pi
    dw = (np.sin(theta) * (np.pi / H) * (2 * np.pi / W))[:, None]
    info = {"id": e["id"], "bgScale": e["bg"]}
    if e["sunAz"] is not None:
        bl = cv2.GaussianBlur(lum, (0, 0), 4)
        sy, sx = np.unravel_index(np.argmax(bl), bl.shape)
        want = 0.25 + e["sunAz"] / 360.0
        im = np.roll(im, int(round((want - (sx + 0.5) / W) * W)), axis=1)
        lum = im @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        sx = int(want * W)
        # вырезаем диск солнца: всё, что ярче порога в радиусе 6 градусов
        yy, xx = np.mgrid[0:H, 0:W]
        el = (0.5 - (sy + 0.5) / H) * np.pi
        phi = ((sx + 0.5) / W - 0.5) * 2 * np.pi
        d = np.array([np.cos(el) * np.cos(phi), np.sin(el), np.cos(el) * np.sin(phi)])
        E = (0.5 - (yy + 0.5) / H) * np.pi
        P = ((xx + 0.5) / W - 0.5) * 2 * np.pi
        cosang = np.cos(E) * np.cos(P) * d[0] + np.sin(E) * d[1] + np.cos(E) * np.sin(P) * d[2]
        ring = (cosang > np.cos(np.radians(9))) & (cosang < np.cos(np.radians(6)))
        cap = np.maximum(np.percentile(im[ring], 90, axis=0), 1e-3)
        disk = cosang > np.cos(np.radians(6))
        excess = np.where(disk[..., None], np.maximum(im - cap, 0), 0)
        sunE = (excess * dw[..., None]).sum((0, 1))
        im = im - excess
        info["sun"] = dict(dir=[float(v) for v in d], irradiance=[float(v) for v in sunE])
    else:
        im = np.roll(im, int(e["shift"] * W), axis=1)
    mean = float(((im @ np.array([0.2126, 0.7152, 0.0722], np.float32)) * dw).sum() / (4 * np.pi))
    info["meanLum"] = mean
    small = cv2.resize(im, (1024, 512), interpolation=cv2.INTER_AREA)
    cv2.imwrite(os.path.join(OUT, f"env_{key}.hdr"), small[:, :, ::-1])
    srgb = np.clip(im / e["bg"], 0, 1)
    srgb = np.where(srgb <= 0.0031308, srgb * 12.92, 1.055 * srgb ** (1 / 2.4) - 0.055)
    Image.fromarray((srgb * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, f"bg_{key}.jpg"), quality=93)
    meta[key] = info
    print(key, json.dumps(info))
json.dump(meta, open(os.path.join(OUT, "envs.json"), "w"), indent=1)

# --- материалы ------------------------------------------------------------
ACG = {"leather": ("Leather026", 1024), "carpet": ("Carpet012", 1024)}
for name, (aid, size) in ACG.items():
    z = zipfile.ZipFile(dl(f"https://ambientcg.com/get?file={aid}_2K-JPG.zip", aid + ".zip"))
    for n in z.namelist():
        for suf, short in (("_NormalGL.jpg", "n"), ("_Roughness.jpg", "r"), ("_Color.jpg", "c")):
            if n.endswith(suf):
                Image.open(io.BytesIO(z.read(n))).convert("RGB").resize((size, size), Image.LANCZOS).save(
                    os.path.join(OUT, "tex", f"{name}_{short}.jpg"), quality=92)
j = json.load(urllib.request.urlopen(urllib.request.Request("https://api.polyhaven.com/files/scuba_suede", headers=UA)))
for k, short in (("Diffuse", "c"), ("nor_gl", "n"), ("Rough", "r")):
    p = dl(j[k]["2k"]["jpg"]["url"], f"suede_{short}.jpg")
    Image.open(p).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, "tex", f"suede_{short}.jpg"), quality=92)

# --- веса денойзера ---------------------------------------------------------
w = dl("https://raw.githubusercontent.com/RenderKit/oidn-weights/master/rt_hdr_alb_nrm.tza", "rt_hdr_alb_nrm.tza")
b = open(w, "rb").read()
if b[:10].startswith(b"version ht"):
    os.remove(w)
    w = dl("https://media.githubusercontent.com/media/RenderKit/oidn-weights/master/rt_hdr_alb_nrm.tza", "rt_hdr_alb_nrm.tza")
    b = open(w, "rb").read()
open(os.path.join(OUT, "rt_hdr_alb_nrm.tza"), "wb").write(b)
for r, _, fs in os.walk(OUT):
    for f in fs:
        print(os.path.relpath(os.path.join(r, f), OUT), os.path.getsize(os.path.join(r, f)) // 1024, "KB")

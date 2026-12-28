"""CC0-материалы для дороги и обочины (ambientCG) и модели деревьев (Poly Haven) в .cache/trees.
Импосторы деревьев из моделей снимает tools/bake-trees.mjs."""
import io, json, os, urllib.request, zipfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE, OUT = os.path.join(ROOT, ".cache"), os.path.join(ROOT, "public", "assets", "tex")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0"}


def dl(url, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if not os.path.exists(path):
        print("download", url, flush=True)
        r = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300)
        with open(path + ".part", "wb") as f:
            while b := r.read(1 << 20):
                f.write(b)
        os.replace(path + ".part", path)
    return path


for name, aid in {"asphalt": "Asphalt031", "grass": "Ground037", "concrete": "Concrete034"}.items():
    z = zipfile.ZipFile(dl(f"https://ambientcg.com/get?file={aid}_2K-JPG.zip", os.path.join(CACHE, aid + ".zip")))
    for n in z.namelist():
        for suf, short in (("_NormalGL.jpg", "n"), ("_Color.jpg", "c"), ("_Displacement.jpg", "h")):
            if n.endswith(suf) and not (short == "h" and name != "asphalt"):
                Image.open(io.BytesIO(z.read(n))).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, f"{name}_{short}.jpg"), quality=90)
    print(name, flush=True)

for k in ["fir_sapling_medium", "tree_small_02", "shrub_02", "fir_tree_01"]:
    j = json.load(urllib.request.urlopen(urllib.request.Request("https://api.polyhaven.com/files/" + k, headers=UA), timeout=60))
    q = j["gltf"]["1k"]["gltf"]
    d = os.path.join(CACHE, "trees", k)
    print(k, sum(v["size"] for v in q["include"].values()) // 1000000, "MB", flush=True)
    for n, v in q["include"].items():
        dl(v["url"], os.path.join(d, n))
    dl(q["url"], os.path.join(d, k + ".gltf"))
    # маска листвы лежит отдельно от glTF
    for part in ("twig_alpha", "twigs_alpha", "leaves_alpha", "alpha"):
        if part in j:
            dl(j[part]["1k"]["png" if "png" in j[part]["1k"] else "jpg"]["url"], os.path.join(d, "alpha_" + part + ".png"))
print("готово", flush=True)

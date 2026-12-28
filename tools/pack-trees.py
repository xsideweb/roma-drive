"""Собирает импосторы из .cache/imp в атлас 8 x 1: public/assets/tex/trees_{c,n}.webp + trees.json (размеры в метрах)."""
import json, os
import cv2, numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
I, OUT = os.path.join(ROOT, ".cache", "imp"), os.path.join(ROOT, "public", "assets", "tex")
T = ["fir_tree_01_a_LOD0_0", "fir_tree_01_a_LOD0_1", "fir_tree_01_b_LOD0_0", "fir_tree_01_b_LOD0_1", "fir_tree_01_c_LOD0_0", "fir_sapling_medium_a_LOD0_0", "fir_sapling_medium_b_LOD0_1", "Scene_0"]
W, H = 512, 1024
C, N, meta = np.zeros((H, W * 8, 4), np.uint8), np.zeros((H, W * 8, 3), np.uint8), []
for i, k in enumerate(T):
    c, n, m = np.array(Image.open(f"{I}/{k}_c.png").convert("RGBA")), np.array(Image.open(f"{I}/{k}_n.png").convert("RGBA")), json.load(open(f"{I}/{k}.json"))
    ys, xs = np.where(c[..., 3] > 40); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    meta.append(dict(w=m["w"] * (x1 - x0) / c.shape[1], h=m["h"] * (y1 - y0) / c.shape[0]))
    c, n = c[y0:y1, x0:x1].astype(np.float32), n[y0:y1, x0:x1].astype(np.float32)
    a = c[..., 3:] / 255
    pad = 6; sz = (W - 2 * pad, H - pad)
    f = lambda q: cv2.resize(q, sz, interpolation=cv2.INTER_AREA).reshape(sz[1], sz[0], -1)
    # цвет расползается под прозрачность, иначе на мипах появляется тёмная кайма
    def fill(rgb, a):
        num, den = f(rgb * a), f(a); out, w = num.copy(), den.copy()
        for s in (2, 5, 12, 40):
            out += cv2.GaussianBlur(num, (0, 0), s) * 0.02 / s; w += cv2.GaussianBlur(den, (0, 0), s).reshape(den.shape) * 0.02 / s
        return out / np.maximum(w, 1e-5)
    s = slice(pad, H), slice(i * W + pad, i * W + W - pad)
    C[s] = np.concatenate([np.clip(fill(c[..., :3], a), 0, 255), np.clip(f(a) * 1.25, 0, 1) * 255], 2).astype(np.uint8)
    N[s] = np.clip(fill(n[..., :3], a), 0, 255).astype(np.uint8)
Image.fromarray(C).save(f"{OUT}/trees_c.webp", quality=88, exact=True); Image.fromarray(N).save(f"{OUT}/trees_n.webp", quality=85)
json.dump(meta, open(f"{OUT}/trees.json", "w")); print(meta, os.path.getsize(f"{OUT}/trees_c.webp") // 1024, os.path.getsize(f"{OUT}/trees_n.webp") // 1024, "KB")

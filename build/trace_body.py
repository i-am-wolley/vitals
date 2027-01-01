"""Trace the anatomical reference plate into SVG paths for the muscle map.

Reads Body reference/istockphoto-1479094263-612x612.jpg — a flat two-tone
anatomy chart — and emits docs/bodymap.js containing the body outline and every
muscle blob as an SVG path, each tagged with the muscle group it belongs to.

Run it again only if the reference image changes:

    python build/trace_body.py [--debug]

--debug also writes a coloured PNG showing how each blob was classified, which
is the only sane way to check the group assignments.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "Body reference", "istockphoto-1479094263-612x612.jpg")
OUT = os.path.join(ROOT, "docs", "bodymap.js")

MUSCLE_T = 140      # below this grey is muscle fill
BODY_T = 205        # below this is either outline or fill
MIN_AREA = 40       # px, drops speckle and stroke fragments
RDP_EPS = 0.9       # px, contour simplification tolerance

# ---------------------------------------------------------------- contours


def trace_contour(mask: np.ndarray) -> list[tuple[int, int]]:
    """Moore-neighbour boundary trace of one filled component."""
    ys, xs = np.nonzero(mask)
    if not len(ys):
        return []
    start = (int(ys.min()), int(xs[ys == ys.min()].min()))
    h, w = mask.shape

    def solid(p):
        y, x = p
        return 0 <= y < h and 0 <= x < w and mask[y, x]

    # clockwise neighbourhood starting west
    nbrs = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]
    contour = [start]
    cur = start
    b_idx = 0
    first_move = None
    for _ in range(4 * mask.size):
        found = False
        for k in range(8):
            idx = (b_idx + k) % 8
            dy, dx = nbrs[idx]
            cand = (cur[0] + dy, cur[1] + dx)
            if solid(cand):
                if first_move is None:
                    first_move = (cand, idx)
                elif cand == first_move[0] and cur == start:
                    return contour
                contour.append(cand)
                # back up to the neighbour before the one we came from
                b_idx = (idx + 5) % 8
                cur = cand
                found = True
                break
        if not found:
            break
        if len(contour) > 3 and cur == start:
            break
    return contour


def rdp(points: list, eps: float) -> list:
    """Ramer-Douglas-Peucker, iterative so deep contours can't blow the stack."""
    if len(points) < 3:
        return points
    keep = np.zeros(len(points), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    pts = np.asarray(points, dtype=float)
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        a, b = pts[i], pts[j]
        seg = b - a
        norm = np.hypot(*seg)
        chunk = pts[i + 1:j]
        if norm == 0:
            d = np.hypot(*(chunk - a).T)
        else:
            d = np.abs(seg[0] * (a[1] - chunk[:, 1]) - (a[0] - chunk[:, 0]) * seg[1]) / norm
        k = int(np.argmax(d))
        if d[k] > eps:
            idx = i + 1 + k
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [points[i] for i in np.nonzero(keep)[0]]


def to_path(points, ox, oy, scale, dp=1) -> str:
    out = []
    for i, (y, x) in enumerate(points):
        px = round((x - ox) * scale, dp)
        py = round((y - oy) * scale, dp)
        out.append(f"{'M' if i == 0 else 'L'}{px},{py}")
    return "".join(out) + "Z"


# ---------------------------------------------------------------- grouping

def classify(view: str, nx: float, ny: float, area: float) -> str | None:
    """Map a blob centroid, normalised to the figure box, onto a muscle group.

    nx is 0 at the figure's left edge and 1 at its right; ny is 0 at the crown
    and 1 at the soles. `off` is distance from the centreline, which makes the
    rules side-agnostic.
    """
    off = abs(nx - 0.5)

    if view == "front":
        if ny < 0.150:                       # sternocleidomastoid
            return None
        if ny < 0.175:                       # upper trapezius slivers
            return "traps" if off > 0.065 else None
        if ny < 0.210:
            return "shoulders" if off > 0.16 else None
        if ny < 0.245:                       # pectorals, and the deltoid tail
            return "chest" if off < 0.16 else ("shoulders" if off < 0.33 else None)
        if ny < 0.455:
            if off > 0.275:
                return "forearms" if ny > 0.36 else "biceps"
            if off > 0.21:
                return "biceps" if ny < 0.36 else "forearms"
            return "obliques" if off > 0.10 else "abs"
        if ny < 0.75:
            return "quads"
        return "calves"

    # back
    if ny < 0.16:
        return None
    if ny < 0.25:
        return "shoulders" if off > 0.22 else "traps"
    if ny < 0.37:
        return "triceps" if off > 0.22 else "lats"
    if ny < 0.46:
        return "forearms" if off > 0.27 else "lats"
    if ny < 0.55:
        return "glutes"
    if ny < 0.73:
        return "hamstrings"
    return "calves"


# ---------------------------------------------------------------- extraction

def extract(gray: np.ndarray, view: str, ox: float, oy: float, scale: float):
    body = ndimage.binary_fill_holes(gray < BODY_T)
    body = ndimage.binary_closing(body, np.ones((3, 3)))
    outline = to_path(rdp(trace_contour(body), RDP_EPS), ox, oy, scale)

    muscle = gray < MUSCLE_T
    # The chart's hairline separators are dark too; opening removes them so the
    # bellies come apart into individual blobs instead of one black mass.
    core = ndimage.binary_opening(muscle, np.ones((3, 3)))
    labels, n = ndimage.label(core)

    shapes = []
    stats = []
    for i in range(1, n + 1):
        blob = labels == i
        area = int(blob.sum())
        if area < MIN_AREA:
            continue
        # grow back the pixel the opening shaved off, without re-merging
        blob = ndimage.binary_dilation(blob, np.ones((3, 3))) & muscle
        cy, cx = ndimage.center_of_mass(blob)
        ys, xs = np.nonzero(body)
        nx = (cx - xs.min()) / (xs.max() - xs.min())
        ny = (cy - ys.min()) / (ys.max() - ys.min())
        group = classify(view, nx, ny, area)
        stats.append((group, round(nx, 3), round(ny, 3), area))
        if group is None:
            continue
        pts = rdp(trace_contour(blob), RDP_EPS)
        if len(pts) < 4:
            continue
        shapes.append({"g": group, "d": to_path(pts, ox, oy, scale)})
    return outline, shapes, stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(SRC):
        sys.exit(f"reference image not found: {SRC}")

    gray = np.asarray(Image.open(SRC).convert("L"), dtype=np.uint8)
    h, w = gray.shape

    # The plate holds two figures side by side; find the white gutter.
    ink = (gray < BODY_T).sum(axis=0)
    mid = w // 2
    gutter = mid
    for d in range(w // 6):
        if ink[mid + d] == 0:
            gutter = mid + d
            break
        if ink[mid - d] == 0:
            gutter = mid - d
            break

    halves = {"front": gray[:, :gutter], "back": gray[:, gutter:]}

    # One shared scale so the two figures match: normalise on the taller body.
    boxes = {}
    for k, g in halves.items():
        b = ndimage.binary_fill_holes(g < BODY_T)
        ys, xs = np.nonzero(b)
        boxes[k] = (ys.min(), ys.max(), xs.min(), xs.max())
    tallest = max(boxes[k][1] - boxes[k][0] for k in boxes)
    scale = 460.0 / tallest

    out = {}
    for k, g in halves.items():
        y0, y1, x0, x1 = boxes[k]
        cx = (x0 + x1) / 2
        ox = cx - (110 / scale)          # centre the figure at x = 110
        oy = y0 - (10 / scale)           # 10 units of headroom
        outline, shapes, stats = extract(g, k, ox, oy, scale)
        out[k] = {"outline": outline, "shapes": shapes}
        groups = {}
        for grp, nx, ny, area in stats:
            groups.setdefault(grp, []).append(area)
        print(f"{k}: {len(shapes)} muscle shapes")
        for grp in sorted(groups, key=lambda x: (x is None, x)):
            print(f"    {str(grp):<12} {len(groups[grp]):>2} blobs, {sum(groups[grp]):>6} px")
        if args.debug:
            dump_debug(g, k, stats)

    width = 220
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("/* Generated by build/trace_body.py from the anatomical reference plate.\n"
                "   Do not hand-edit: re-run the script instead. */\n")
        f.write(f"const BODY_VIEWBOX = '0 0 {width} 480';\n")
        for k in ("front", "back"):
            f.write(f"const BODY_{k.upper()} = {json.dumps(out[k], separators=(',', ':'))};\n")
    print(f"\nwrote {OUT}  ({os.path.getsize(OUT) / 1024:.0f} KB)")


def dump_debug(gray, view, stats):
    """Colour each blob by the group it was assigned, to eyeball the mapping."""
    palette = {
        "traps": (240, 160, 60), "shoulders": (230, 90, 40), "chest": (210, 60, 60),
        "lats": (120, 90, 200), "abs": (60, 160, 230), "obliques": (60, 200, 200),
        "biceps": (90, 200, 90), "triceps": (40, 150, 70), "forearms": (150, 220, 120),
        "glutes": (230, 130, 200), "hamstrings": (170, 80, 160), "quads": (250, 210, 70),
        "calves": (120, 120, 120), None: (225, 225, 225),
    }
    muscle = gray < MUSCLE_T
    core = ndimage.binary_opening(muscle, np.ones((3, 3)))
    labels, n = ndimage.label(core)
    rgb = np.full(gray.shape + (3,), 255, dtype=np.uint8)
    idx = 0
    for i in range(1, n + 1):
        blob = labels == i
        if blob.sum() < MIN_AREA:
            continue
        rgb[ndimage.binary_dilation(blob, np.ones((3, 3))) & muscle] = palette.get(stats[idx][0], (0, 0, 0))
        idx += 1
    path = os.path.join(ROOT, f"build/_debug_{view}.png")
    Image.fromarray(rgb).save(path)
    print(f"    debug image: {path}")


if __name__ == "__main__":
    main()

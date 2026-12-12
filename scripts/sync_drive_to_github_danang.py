# -*- coding: utf-8 -*-
"""
Đồng bộ kết quả 1:1 mới nhất (hỗ trợ v8/v9 & hậu tố trùng Drive ' (1)') từ không gian cộng tác
Google Drive (DANANG_3D_DIGITAL_TWIN) sang repo GitHub trên Linux Cloud VM (qua `gdrive` CLI)
hoặc thư mục Drive cục bộ, thực hiện:
- Gom nhóm mọi .glb theo canonical ID và tính effective_version theo thứ tự thời gian.
- Kiểm định nhị phân chặt mọi .glb (glTF 2.0, meshes > 0, không NaN/Inf, < 95 MB).
- DEM-Conformal Rebasing + `gltf-transform prune` cho tiểu khu microblocks lên địa hình thật.
- Nén Draco + tối ưu texture (draco3dgltf + sharp / @gltf-transform/cli fallback).
- Đồng bộ `research_1to1/*.json`, cập nhật `api/world-index.json`, `state/TASK_BOARD.json`,
  `state/drive_sync_source_map.json`.
- Tuyệt đối KHÔNG chạm hay ghi đè `index.html`, `css/`, `js/`.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import os
import re
import shutil
import struct
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import numpy as np

REPO_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DRIVE_PROJECT = Path(r"I:\My Drive\02 JOB\02 WORKING\VIBE CODE\DANANG_3D_DIGITAL_TWIN")
DRACO_WORKER = REPO_DIR / "scripts" / "draco_compress_worker.mjs"

CANDIDATE_TOOLS_NM = [
    os.environ.get("DANANG_TOOLS_NODE_MODULES", ""),
    os.environ.get("HCMC_TOOLS_NODE_MODULES", ""),
    "/home/antigravity/.danang_tools/node_modules",
    r"D:\MAA\HCMC_3D_DIGITAL_TWIN\tools_env\node_modules",
]


def find_tools_node_modules() -> str:
    for cand in CANDIDATE_TOOLS_NM:
        if cand and Path(cand).exists():
            return cand
    return "/home/antigravity/.danang_tools/node_modules"


def find_gltf_transform_bin() -> Optional[str]:
    candidates = [
        "/home/antigravity/.danang_tools/node_modules/.bin/gltf-transform",
        str(Path(find_tools_node_modules()) / ".bin" / "gltf-transform"),
        shutil.which("gltf-transform") or "",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return c
    return None


TERRAIN_FOLLOW_KEYS = (
    "ROAD",
    "RAILWAY",
    "WATER",
    "PROMENADE",
    "SEAWALL",
    "CLIFF",
    "ROCK",
    "CORAL",
    "PLAZA",
)


def parse_glb_raw(path: Path) -> Tuple[Dict[str, Any], bytearray]:
    raw = path.read_bytes()
    if len(raw) < 28 or raw[:4] != b"glTF":
        raise ValueError(f"{path.name} sai header glTF")
    magic, version, total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2 or total_len < 28 or total_len > len(raw):
        raise ValueError(f"{path.name} header glTF 2.0 không hợp lệ (version={version}, len={total_len})")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    if jtype != 0x4E4F534A or 20 + jlen > len(raw):
        raise ValueError(f"{path.name} thiếu hoặc lỗi JSON chunk")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    if b_off + 8 > len(raw):
        return gltf, bytearray()
    blen, btype = struct.unpack_from("<II", raw, b_off)
    if btype != 0x004E4942 or b_off + 8 + blen > len(raw):
        raise ValueError(f"{path.name} thiếu hoặc lỗi BIN chunk")
    bin_buf = bytearray(raw[b_off + 8 : b_off + 8 + blen])
    return gltf, bin_buf


def write_glb_raw(path: Path, gltf: Dict[str, Any], bin_buf: bytearray) -> None:
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    if not gltf.get("buffers"):
        gltf["buffers"] = [{"byteLength": len(bin_buf)}]
    else:
        gltf["buffers"][0]["byteLength"] = len(bin_buf)
        gltf["buffers"][0].pop("uri", None)

    jbytes = bytearray(json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    while len(jbytes) % 4 != 0:
        jbytes.append(0x20)

    total_len = 12 + 8 + len(jbytes) + 8 + len(bin_buf)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    jh = struct.pack("<II", len(jbytes), 0x4E4F534A)
    bh = struct.pack("<II", len(bin_buf), 0x004E4942)
    tmp_path = path.with_suffix(".glb.tmp")
    tmp_path.write_bytes(header + jh + bytes(jbytes) + bh + bytes(bin_buf))
    tmp_path.replace(path)


def read_pos_acc_vec3(gltf: Dict[str, Any], bin_buf: bytearray, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = int(acc["count"])
    stride = int(bv.get("byteStride") or 12)
    if acc.get("componentType") != 5126:
        raise ValueError(f"POSITION componentType={acc.get('componentType')} chưa hỗ trợ")
    if stride == 12:
        return np.frombuffer(bin_buf, dtype=np.float32, count=cnt * 3, offset=base_off).reshape(cnt, 3).copy()
    pts = np.empty((cnt, 3), dtype=np.float32)
    for i in range(cnt):
        pts[i] = struct.unpack_from("<fff", bin_buf, base_off + i * stride)
    return pts


def write_pos_acc_vec3(gltf: Dict[str, Any], bin_buf: bytearray, acc_idx: int, pts: np.ndarray) -> None:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = int(acc["count"])
    stride = int(bv.get("byteStride") or 12)
    pts32 = np.asarray(pts, dtype=np.float32)
    if not np.isfinite(pts32).all():
        raise ValueError("Phát hiện NaN/Infinity sau khi rebase đỉnh")
    if stride == 12:
        raw_bytes = pts32.tobytes()
        bin_buf[base_off : base_off + cnt * 12] = raw_bytes
    else:
        for i in range(cnt):
            struct.pack_into("<fff", bin_buf, base_off + i * stride, float(pts32[i, 0]), float(pts32[i, 1]), float(pts32[i, 2]))
    acc["min"] = [float(pts32[:, 0].min()), float(pts32[:, 1].min()), float(pts32[:, 2].min())]
    acc["max"] = [float(pts32[:, 0].max()), float(pts32[:, 1].max()), float(pts32[:, 2].max())]


def read_indices_1d(gltf: Dict[str, Any], bin_buf: bytearray, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = int(acc["count"])
    ctype = int(acc["componentType"])
    dt = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32}.get(ctype)
    if dt is None:
        raise ValueError(f"Indices componentType={ctype} không hợp lệ")
    stride = int(bv.get("byteStride") or np.dtype(dt).itemsize)
    if stride == np.dtype(dt).itemsize:
        return np.frombuffer(bin_buf, dtype=dt, count=cnt, offset=base_off).astype(np.int64)
    fmt = {5121: "<B", 5123: "<H", 5125: "<I"}[ctype]
    out = np.empty(cnt, dtype=np.int64)
    for i in range(cnt):
        out[i] = struct.unpack_from(fmt, bin_buf, base_off + i * stride)[0]
    return out


def verify_glb_strict(path: Path, max_mb: float = 95.0) -> Dict[str, Any]:
    """Kiểm định chặt GLB: glTF 2.0 header, meshes > 0, không NaN/Inf, size < 95 MB."""
    if not path.exists():
        raise ValueError(f"Không tồn tại tệp: {path}")
    sz = path.stat().st_size
    if sz <= 28:
        raise ValueError(f"{path.name} quá nhỏ ({sz} bytes)")
    if sz >= max_mb * 1_000_000:
        raise ValueError(f"{path.name} đạt/vượt ngưỡng {max_mb} MB ({sz/1e6:.2f} MB)")

    gltf, bin_buf = parse_glb_raw(path)
    meshes = gltf.get("meshes", [])
    if not meshes:
        raise ValueError(f"{path.name} không có mesh nào (meshes=0)")

    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])

    # Kiểm tra NaN/Inf trong toàn bộ accessor min/max
    for idx, acc in enumerate(accessors):
        for bound_key in ("min", "max"):
            if bound_key in acc:
                vals = acc[bound_key]
                if not isinstance(vals, list) or any(not math.isfinite(float(v)) for v in vals):
                    raise ValueError(f"{path.name} accessor[{idx}].{bound_key} chứa NaN/Inf")

    type_comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
    has_position = False
    for m in meshes:
        for pr in m.get("primitives", []):
            attrs = pr.get("attributes") or {}
            pos_idx = attrs.get("POSITION")
            if pos_idx is None:
                continue
            has_position = True
            ext = pr.get("extensions") or {}
            if "KHR_draco_mesh_compression" in ext:
                continue
            pos_count = int(accessors[pos_idx]["count"])
            if pos_count <= 0:
                raise ValueError(f"{path.name} có primitive POSITION count=0")
            # Kiểm tra indices hợp lệ
            idx_acc_i = pr.get("indices")
            if idx_acc_i is not None and "bufferView" in accessors[idx_acc_i]:
                inds = read_indices_1d(gltf, bin_buf, idx_acc_i)
                if len(inds) > 0 and (int(inds.min()) < 0 or int(inds.max()) >= pos_count):
                    raise ValueError(f"{path.name} indices vượt phạm vi POSITION ({inds.min()}..{inds.max()} vs {pos_count})")
            # Kiểm tra NaN/Inf trên các thuộc tính float32 chưa nén
            for attr_name in ("POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"):
                ai = attrs.get(attr_name)
                if ai is None:
                    continue
                acc = accessors[ai]
                if "bufferView" not in acc or int(acc.get("componentType", 0)) != 5126:
                    continue
                ncomp = type_comps.get(acc.get("type", ""), 0)
                if ncomp <= 0:
                    continue
                bv = buffer_views[acc["bufferView"]]
                base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                cnt = int(acc["count"])
                stride = int(bv.get("byteStride") or (4 * ncomp))
                if stride == 4 * ncomp:
                    arr = np.frombuffer(bin_buf, dtype=np.float32, count=cnt * ncomp, offset=base_off)
                    if not np.isfinite(arr).all():
                        raise ValueError(f"{path.name} {attr_name} chứa NaN/Infinity")
                else:
                    fmt = "<" + ("f" * ncomp)
                    for i in range(cnt):
                        vals = struct.unpack_from(fmt, bin_buf, base_off + i * stride)
                        if any(not math.isfinite(v) for v in vals):
                            raise ValueError(f"{path.name} {attr_name} chứa NaN/Infinity")

    if not has_position:
        raise ValueError(f"{path.name} không có primitive POSITION hợp lệ")

    return {"bytes": sz, "meshes": len(meshes), "images": len(gltf.get("images", []))}


def verify_glb_basic(path: Path, max_mb: float = 95.0) -> Dict[str, Any]:
    return verify_glb_strict(path, max_mb=max_mb)


def build_real_dem_sampler(repo_dir: Path) -> Callable[[np.ndarray, np.ndarray], np.ndarray]:
    """Đọc lưới TERRAIN_T_* 161x161 từ toàn bộ 24 ô GLB gốc để nội suy cao độ DEM thực tế."""
    wi = json.loads((repo_dir / "api" / "world-index.json").read_text(encoding="utf-8"))
    tiles_dem: List[Tuple[float, float, float, np.ndarray]] = []
    step = 62.5
    for t in wi.get("tiles", []):
        tp = repo_dir / "assets" / "tiles" / f"{t['tile_id']}.glb"
        if not tp.exists():
            continue
        gltf, bin_buf = parse_glb_raw(tp)
        for m in gltf.get("meshes", []):
            if "TERRAIN" in (m.get("name") or "").upper():
                pi = m["primitives"][0]["attributes"]["POSITION"]
                pts = read_pos_acc_vec3(gltf, bin_buf, pi)
                xmin = float(pts[:, 0].min())
                zmin = float(pts[:, 2].min())
                ix = np.clip(np.rint((pts[:, 0] - xmin) / step).astype(np.int32), 0, 160)
                iz = np.clip(np.rint((pts[:, 2] - zmin) / step).astype(np.int32), 0, 160)
                grid = np.zeros((161, 161), dtype=np.float32)
                grid[iz, ix] = pts[:, 1]
                tiles_dem.append((xmin, zmin, step, grid))
                break

    def sample_vec(xs: np.ndarray, zs: np.ndarray) -> np.ndarray:
        xs_arr = np.asarray(xs, dtype=np.float64)
        zs_arr = np.asarray(zs, dtype=np.float64)
        scalar = xs_arr.ndim == 0
        xs1 = np.atleast_1d(xs_arr)
        zs1 = np.atleast_1d(zs_arr)
        out = np.zeros_like(xs1, dtype=np.float64)
        assigned = np.zeros(xs1.shape, dtype=bool)
        for xmin, zmin, st, grid in tiles_dem:
            mask = (
                (~assigned)
                & (xs1 >= xmin - 1e-3)
                & (xs1 <= xmin + 10000.0 + 1e-3)
                & (zs1 >= zmin - 1e-3)
                & (zs1 <= zmin + 10000.0 + 1e-3)
            )
            if not np.any(mask):
                continue
            fx = np.clip((xs1[mask] - xmin) / st, 0.0, 159.9999)
            fz = np.clip((zs1[mask] - zmin) / st, 0.0, 159.9999)
            i0 = fx.astype(np.int32)
            j0 = fz.astype(np.int32)
            tx = fx - i0
            tz = fz - j0
            y00 = grid[j0, i0]
            y10 = grid[j0, i0 + 1]
            y01 = grid[j0 + 1, i0]
            y11 = grid[j0 + 1, i0 + 1]
            out[mask] = (y00 * (1.0 - tx) + y10 * tx) * (1.0 - tz) + (y01 * (1.0 - tx) + y11 * tx) * tz
            assigned[mask] = True
        return float(out[0]) if scalar else out

    return sample_vec


def build_mb_dem_sampler(
    gltf: Dict[str, Any], bin_buf: bytearray, terr_meshes: List[Dict[str, Any]]
) -> Callable[[np.ndarray, np.ndarray], np.ndarray]:
    """Xây lưới nội suy DEM 64x64 từ TERRAIN_MB_* gốc trong file tiểu khu."""
    all_pts = []
    for m in terr_meshes:
        for pr in m.get("primitives", []):
            pi = pr.get("attributes", {}).get("POSITION")
            if pi is not None:
                all_pts.append(read_pos_acc_vec3(gltf, bin_buf, pi))
    pts = np.vstack(all_pts)
    xmin, zmin = float(pts[:, 0].min()), float(pts[:, 2].min())
    xmax, zmax = float(pts[:, 0].max()), float(pts[:, 2].max())
    gres = 64
    dx = max(1e-3, (xmax - xmin) / (gres - 1))
    dz = max(1e-3, (zmax - zmin) / (gres - 1))

    sums = np.zeros((gres, gres), dtype=np.float64)
    cnts = np.zeros((gres, gres), dtype=np.int32)
    ix = np.clip(np.rint((pts[:, 0] - xmin) / dx).astype(np.int32), 0, gres - 1)
    iz = np.clip(np.rint((pts[:, 2] - zmin) / dz).astype(np.int32), 0, gres - 1)
    np.add.at(sums, (iz, ix), pts[:, 1])
    np.add.at(cnts, (iz, ix), 1)

    grid = np.zeros((gres, gres), dtype=np.float64)
    has = cnts > 0
    grid[has] = sums[has] / cnts[has]

    for _ in range(gres * 2):
        if np.all(has):
            break
        acc_s = np.zeros_like(grid)
        acc_c = np.zeros_like(cnts)
        for sz, sx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            src_z0 = max(0, -sz)
            src_z1 = gres - max(0, sz)
            dst_z0 = max(0, sz)
            dst_z1 = gres - max(0, -sz)
            src_x0 = max(0, -sx)
            src_x1 = gres - max(0, sx)
            dst_x0 = max(0, sx)
            dst_x1 = gres - max(0, -sx)
            m_valid = has[src_z0:src_z1, src_x0:src_x1]
            acc_s[dst_z0:dst_z1, dst_x0:dst_x1] += np.where(m_valid, grid[src_z0:src_z1, src_x0:src_x1], 0.0)
            acc_c[dst_z0:dst_z1, dst_x0:dst_x1] += m_valid.astype(np.int32)
        fill = (~has) & (acc_c > 0)
        if not np.any(fill):
            break
        grid[fill] = acc_s[fill] / acc_c[fill]
        has[fill] = True

    def sample_vec(xs: np.ndarray, zs: np.ndarray) -> np.ndarray:
        xs1 = np.atleast_1d(np.asarray(xs, dtype=np.float64))
        zs1 = np.atleast_1d(np.asarray(zs, dtype=np.float64))
        fx = np.clip((xs1 - xmin) / dx, 0.0, gres - 1.0001)
        fz = np.clip((zs1 - zmin) / dz, 0.0, gres - 1.0001)
        i0 = fx.astype(np.int32)
        j0 = fz.astype(np.int32)
        tx = fx - i0
        tz = fz - j0
        y00 = grid[j0, i0]
        y10 = grid[j0, i0 + 1]
        y01 = grid[j0 + 1, i0]
        y11 = grid[j0 + 1, i0 + 1]
        return (y00 * (1.0 - tx) + y10 * tx) * (1.0 - tz) + (y01 * (1.0 - tx) + y11 * tx) * tz

    return sample_vec


def shift_mesh_vertical_components(
    pts: np.ndarray,
    prim_indices_list: List[np.ndarray],
    mb_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray],
    real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray],
) -> np.ndarray:
    """Gom đỉnh theo liên kết tam giác + khóa (x,z) 25cm để dịch nguyên khối công trình/cây."""
    n = pts.shape[0]
    parent = list(range(n))

    def find(u: int) -> int:
        while parent[u] != u:
            parent[u] = parent[parent[u]]
            u = parent[u]
        return u

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for idx in prim_indices_list:
        for k in range(0, len(idx) - 2, 3):
            a, b, c = int(idx[k]), int(idx[k + 1]), int(idx[k + 2])
            union(a, b)
            union(a, c)

    qx = np.rint(pts[:, 0] * 4.0).astype(np.int64)
    qz = np.rint(pts[:, 2] * 4.0).astype(np.int64)
    first_at_cell: Dict[Tuple[int, int], int] = {}
    for i in range(n):
        key = (int(qx[i]), int(qz[i]))
        prev = first_at_cell.get(key)
        if prev is None:
            first_at_cell[key] = i
        else:
            union(prev, i)

    roots = np.array([find(i) for i in range(n)], dtype=np.int64)
    uniq_roots, inv = np.unique(roots, return_inverse=True)
    m_comp = len(uniq_roots)
    sum_x = np.bincount(inv, weights=pts[:, 0], minlength=m_comp)
    sum_z = np.bincount(inv, weights=pts[:, 2], minlength=m_comp)
    cnt_c = np.bincount(inv, minlength=m_comp)
    cx = sum_x / np.maximum(1, cnt_c)
    cz = sum_z / np.maximum(1, cnt_c)
    dy_comp = real_dem_fn(cx, cz) - mb_dem_fn(cx, cz)

    out = pts.copy()
    out[:, 1] += dy_comp[inv].astype(np.float32)
    return out


def decode_draco_if_needed(glb_path: Path) -> None:
    gltf, _ = parse_glb_raw(glb_path)
    if "KHR_draco_mesh_compression" not in (gltf.get("extensionsUsed") or []):
        return
    gt_bin = find_gltf_transform_bin()
    if not gt_bin:
        raise RuntimeError(f"{glb_path.name} đã nén Draco nhưng thiếu gltf-transform để giải nén trước khi rebase")
    in_tmp = glb_path.with_name(f"{glb_path.stem}.draco_in.glb")
    raw_tmp = glb_path.with_name(f"{glb_path.stem}.raw.glb")
    shutil.copy2(glb_path, in_tmp)
    try:
        subprocess.run([gt_bin, "copy", str(in_tmp), str(raw_tmp)], check=True, capture_output=True, text=True)
        raw_tmp.replace(glb_path)
    finally:
        for p in (in_tmp, raw_tmp):
            if p.exists():
                p.unlink()


def prune_glb_with_gltf_transform(glb_path: Path) -> None:
    gt_bin = find_gltf_transform_bin()
    if not gt_bin:
        return
    in_tmp = glb_path.with_name(f"{glb_path.stem}.prune_in.glb")
    pruned_tmp = glb_path.with_name(f"{glb_path.stem}.pruned.glb")
    shutil.copy2(glb_path, in_tmp)
    try:
        subprocess.run([gt_bin, "prune", str(in_tmp), str(pruned_tmp)], check=True, capture_output=True, text=True)
        if pruned_tmp.exists() and pruned_tmp.stat().st_size > 28:
            pruned_tmp.replace(glb_path)
    finally:
        for p in (in_tmp, pruned_tmp):
            if p.exists():
                p.unlink()


def rebase_microblock_glb_to_real_dem(
    glb_path: Path, real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray]
) -> Dict[str, Any]:
    """Gỡ TERRAIN_MB & nước mực biển của tiểu khu và chiếu lại phần còn lại lên DEM thật."""
    decode_draco_if_needed(glb_path)
    gltf, bin_buf = parse_glb_raw(glb_path)
    meshes = gltf.get("meshes", [])
    terr_meshes = [m for m in meshes if "TERRAIN" in (m.get("name") or "").upper()]
    if not terr_meshes:
        return {"kept": len(meshes), "removed": 0, "reason": "NO_TERRAIN_MB"}

    mb_dem_fn = build_mb_dem_sampler(gltf, bin_buf, terr_meshes)

    remove_mesh_indices = set()
    kept_names: List[str] = []
    removed_names: List[str] = []

    for m_idx, m in enumerate(meshes):
        nm = (m.get("name") or "").upper()
        if "TERRAIN" in nm:
            remove_mesh_indices.add(m_idx)
            removed_names.append(m.get("name", ""))
            continue
        if "SEA" in nm or "WATER" in nm:
            ymax = -1e9
            for pr in m.get("primitives", []):
                pi = pr.get("attributes", {}).get("POSITION")
                if pi is not None:
                    acc = gltf["accessors"][pi]
                    if "max" in acc:
                        ymax = max(ymax, float(acc["max"][1]))
                    else:
                        ymax = max(ymax, float(read_pos_acc_vec3(gltf, bin_buf, pi)[:, 1].max()))
            if ymax <= 0.35:
                remove_mesh_indices.add(m_idx)
                removed_names.append(m.get("name", ""))
                continue
        kept_names.append(m.get("name", ""))

    if not kept_names:
        raise ValueError(f"{glb_path.name} không còn mesh công trình nào sau khi gỡ TERRAIN_MB")

    nodes = gltf.get("nodes", [])
    removed_node_indices = set()
    for n_idx, nd in enumerate(nodes):
        if nd.get("mesh") in remove_mesh_indices:
            if nd.get("children"):
                nd.pop("mesh", None)
            else:
                removed_node_indices.add(n_idx)

    if removed_node_indices:
        for sc in gltf.get("scenes", []):
            if "nodes" in sc:
                sc["nodes"] = [i for i in sc["nodes"] if i not in removed_node_indices]
        for nd in nodes:
            if "children" in nd:
                nd["children"] = [i for i in nd["children"] if i not in removed_node_indices]

    acc_usage: Dict[int, Dict[str, Any]] = {}
    for m_idx, m in enumerate(meshes):
        if m_idx in remove_mesh_indices:
            continue
        nm = (m.get("name") or "").upper()
        is_follow = any(k in nm for k in TERRAIN_FOLLOW_KEYS)
        for pr in m.get("primitives", []):
            pi = pr.get("attributes", {}).get("POSITION")
            if pi is None:
                continue
            slot = acc_usage.setdefault(pi, {"follow": is_follow, "nm": nm, "indices_list": []})
            if is_follow:
                slot["follow"] = True
            ii = pr.get("indices")
            if ii is not None:
                slot["indices_list"].append(read_indices_1d(gltf, bin_buf, ii))

    for acc_idx, info in acc_usage.items():
        pts = read_pos_acc_vec3(gltf, bin_buf, acc_idx)
        if info["follow"]:
            xs, zs = pts[:, 0], pts[:, 2]
            mb_y = mb_dem_fn(xs, zs)
            real_y = real_dem_fn(xs, zs)
            new_y = pts[:, 1].astype(np.float64) + (real_y - mb_y)
            nm = info["nm"]
            if "ROAD" in nm or "PLAZA" in nm:
                new_y = np.maximum(new_y, real_y + 0.20)
            elif "WATER" in nm:
                new_y = np.maximum(new_y, real_y + 0.15)
            new_pts = pts.copy()
            new_pts[:, 1] = new_y.astype(np.float32)
        else:
            ind_list = info["indices_list"]
            if not ind_list:
                ind_list = [np.arange(pts.shape[0], dtype=np.int64)]
            new_pts = shift_mesh_vertical_components(pts, ind_list, mb_dem_fn, real_dem_fn)

        write_pos_acc_vec3(gltf, bin_buf, acc_idx, new_pts)

    write_glb_raw(glb_path, gltf, bin_buf)
    prune_glb_with_gltf_transform(glb_path)
    return {
        "kept": len(kept_names),
        "removed": len(removed_names),
        "removed_names": removed_names,
        "accessors_rebased": len(acc_usage),
    }


def parse_canonical_asset(stem: str) -> Tuple[str, int]:
    """Chuẩn hóa tên tài sản từ Drive: tước hậu tố trùng ' (1)' và phiên bản '_v8'."""
    s = stem.strip()
    explicit_ver = 0
    while True:
        s_no_dup = re.sub(r"\s*\(\d+\)$", "", s).strip()
        m = re.search(r"_v(\d+)$", s_no_dup, flags=re.IGNORECASE)
        if m:
            explicit_ver = max(explicit_ver, int(m.group(1)))
            s = s_no_dup[: m.start()].strip()
            continue
        if s_no_dup != s:
            s = s_no_dup
            continue
        break
    return s, explicit_ver


def parse_drive_mtime(iso_str: str) -> float:
    if not iso_str:
        return 0.0
    return datetime.fromisoformat(iso_str.replace("Z", "+00:00")).timestamp()


def gdrive_ls_json(folder_id: str) -> List[Dict[str, Any]]:
    out = subprocess.check_output(
        ["gdrive", "readonly", "ls", folder_id, "--json"],
        text=True,
        encoding="utf-8",
    )
    return json.loads(out)


def gdrive_download(file_id: str, out_path: Path) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["gdrive", "readonly", "download", file_id, "--out", str(out_path)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    )
    return out_path


def assign_chronological_versions(grouped: Dict[str, List[Dict[str, Any]]]) -> None:
    """
    Tính effective_version theo dòng thời gian cho từng canonical_id:
    một số worker ghi đè tên gốc <id>.glb sau _v7.glb nên bản mới nhất mang explicit_ver=0
    nhưng mtime mới hơn -> suy diễn chính xác thành v8!
    """
    for cid, items in grouped.items():
        items.sort(key=lambda x: (x["mtime"], x["explicit_version"], x["size"]))
        running = 0
        for it in items:
            ev = it["explicit_version"]
            if ev > 0:
                eff = ev
                running = max(running, eff)
            else:
                running += 1
                eff = running
            it["version"] = eff
        items.sort(key=lambda x: (x["version"], x["mtime"], x["explicit_version"], x["size"]), reverse=True)


def select_best_drive_glbs(
    src_root: Path, valid_ids: Set[str], max_mb: float = 95.0
) -> Dict[str, List[Dict[str, Any]]]:
    """Gom ứng viên GLB hợp lệ từ Drive mount local theo canonical_id."""
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    if not src_root.exists():
        return grouped
    for gp in sorted(src_root.rglob("*.glb")):
        cid, ev = parse_canonical_asset(gp.stem)
        if cid not in valid_ids:
            continue
        try:
            info = verify_glb_strict(gp, max_mb=max_mb)
        except Exception as e:
            print(f"[SKIP_BAD_GLB] {gp.name}: {e}")
            continue
        st = gp.stat()
        grouped.setdefault(cid, []).append({
            "canonical_id": cid,
            "explicit_version": ev,
            "version": max(1, ev),
            "mtime": float(st.st_mtime),
            "size": int(st.st_size),
            "path": gp,
            "file_id": None,
            "source_name": gp.name,
            "info": info,
        })
    assign_chronological_versions(grouped)
    return grouped


def collect_remote_drive_glbs(
    folder_ids: List[str], valid_ids: Set[str], max_mb: float = 95.0, recurse_subfolders: bool = True
) -> Dict[str, List[Dict[str, Any]]]:
    """Liệt kê và gom nhóm ứng viên GLB trực tiếp qua `gdrive readonly ls`."""
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    visited_folders: Set[str] = set()
    queue = list(folder_ids)
    while queue:
        fid = queue.pop(0)
        if not fid or fid in visited_folders:
            continue
        visited_folders.add(fid)
        for item in gdrive_ls_json(fid):
            mime = item.get("mimeType", "")
            name = item.get("name", "")
            if mime == "application/vnd.google-apps.folder":
                if recurse_subfolders and item.get("id"):
                    queue.append(item["id"])
                continue
            if not name.lower().endswith(".glb"):
                continue
            stem = name[:-4]
            cid, ev = parse_canonical_asset(stem)
            if cid not in valid_ids:
                continue
            sz = int(item.get("size") or 0)
            if sz >= max_mb * 1_000_000:
                print(f"[SKIP_OVERSIZE_REMOTE] {name}: {sz/1e6:.2f} MB >= {max_mb} MB")
                continue
            grouped.setdefault(cid, []).append({
                "canonical_id": cid,
                "explicit_version": ev,
                "version": max(1, ev),
                "mtime": parse_drive_mtime(item.get("modifiedTime", "")),
                "size": sz,
                "path": None,
                "file_id": item["id"],
                "source_name": name,
                "modified_time_iso": item.get("modifiedTime", ""),
            })
    assign_chronological_versions(grouped)
    return grouped


def cleanup_duplicate_asset_files(dst_root: Path, valid_ids: Set[str]) -> int:
    """Xóa mọi tệp GLB thừa (*_v8.glb, * (1).glb...) trong thư mục tài sản web."""
    removed = 0
    if not dst_root.exists():
        return 0
    for gp in dst_root.glob("*.glb"):
        if gp.stem not in valid_ids:
            gp.unlink()
            removed += 1
    return removed


def compress_draco_batch(files: List[Any]) -> None:
    if not files:
        return
    tools_nm = find_tools_node_modules()
    gt_bin = find_gltf_transform_bin()

    failed_or_skipped: List[Path] = []
    if DRACO_WORKER.exists() and shutil.which("node"):
        jobs = []
        for item in files:
            fp, kind = item if isinstance(item, tuple) else (item, "landmark")
            jobs.append({"filePath": str(fp), "kind": kind})
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump(jobs, tf)
            jpath = tf.name
        try:
            env = dict(os.environ)
            env["DANANG_TOOLS_NODE_MODULES"] = tools_nm
            env["HCMC_TOOLS_NODE_MODULES"] = tools_nm
            proc = subprocess.run(
                ["node", str(DRACO_WORKER), jpath],
                check=True,
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            if proc.stdout.strip():
                res_list = json.loads(proc.stdout.strip().splitlines()[-1])
                ok_cnt = sum(1 for r in res_list if r.get("ok") and not r.get("skipped"))
                skip_cnt = sum(1 for r in res_list if r.get("skipped"))
                err_items = [r for r in res_list if not r.get("ok")]
                total_orig = sum(int(r.get("origSize") or 0) for r in res_list if r.get("ok"))
                total_new = sum(int(r.get("newSize") or 0) for r in res_list if r.get("ok"))
                print(
                    f"[DRACO_BATCH] compressed={ok_cnt}, skipped={skip_cnt}, errors={len(err_items)} | "
                    f"{total_orig/1e6:.2f} MB -> {total_new/1e6:.2f} MB"
                )
                for er in err_items:
                    print(f"  [DRACO_ERR] {er.get('filePath')}: {er.get('error')}")
                    failed_or_skipped.append(Path(er["filePath"]))
        finally:
            if os.path.exists(jpath):
                os.remove(jpath)
    else:
        failed_or_skipped = [item[0] if isinstance(item, tuple) else item for item in files]

    # Fallback sang @gltf-transform/cli draco nếu draco_compress_worker lỗi file nào
    if failed_or_skipped and gt_bin:
        for fp in failed_or_skipped:
            if not fp.exists():
                continue
            tmp_out = fp.with_name(f"{fp.stem}.gt.glb")
            try:
                subprocess.run(
                    [gt_bin, "draco", str(fp), str(tmp_out), "--method", "edgebreaker"],
                    check=True,
                    capture_output=True,
                    text=True,
                )
                verify_glb_strict(tmp_out, max_mb=95.0)
                if tmp_out.stat().st_size < fp.stat().st_size:
                    tmp_out.replace(fp)
                    print(f"  [DRACO_FALLBACK_OK] {fp.name}: {fp.stat().st_size/1e6:.2f} MB")
            except Exception as e:
                print(f"  [DRACO_FALLBACK_ERR] {fp.name}: {e}")
            finally:
                if tmp_out.exists():
                    tmp_out.unlink()


def compute_landmark_skirt_m(lm: Dict[str, Any], real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray]) -> float:
    if lm.get("category") == "bridges":
        return 0.0
    cx = float(lm["x"])
    cz = float(lm["z"])
    gy = float(lm.get("ground_y", 0.0))
    spans = lm.get("span_m") or [80.0, 80.0]
    sx = float(spans[0]) * 0.5
    sz = float(spans[1]) * 0.5
    xs = []
    zs = []
    for dx in (-sx, 0.0, sx):
        for dz in (-sz, 0.0, sz):
            xs.append(cx + dx)
            zs.append(cz + dz)
    min_dem = float(np.min(real_dem_fn(np.array(xs), np.array(zs))))
    drop_m = gy - min_dem
    if drop_m >= 2.5:
        return round(drop_m + 6.0, 1)
    return 0.0


def load_project_config(use_gdrive: bool) -> Dict[str, Any]:
    local_cfg_path = REPO_DIR / "state" / "PROJECT_CONFIG.json"
    cfg = json.loads(local_cfg_path.read_text(encoding="utf-8"))
    if use_gdrive:
        state_id = (cfg.get("drive") or {}).get("tier_folder_ids", {}).get("00_STATE")
        if state_id:
            try:
                items = gdrive_ls_json(state_id)
                pc = next((x for x in items if x.get("name") == "PROJECT_CONFIG.json"), None)
                if pc:
                    with tempfile.TemporaryDirectory() as td:
                        tmp_cfg = Path(td) / "PROJECT_CONFIG.json"
                        gdrive_download(pc["id"], tmp_cfg)
                        remote_cfg = json.loads(tmp_cfg.read_text(encoding="utf-8"))
                        if (remote_cfg.get("drive") or {}).get("tier_folder_ids"):
                            cfg = remote_cfg
            except Exception as e:
                print(f"[WARN] Dùng PROJECT_CONFIG.json cục bộ ({e})")
    return cfg


def sync_research_specs_remote(folder_id: str, dst_res: Path) -> int:
    dst_res.mkdir(parents=True, exist_ok=True)
    items = gdrive_ls_json(folder_id)
    best_specs: Dict[str, Dict[str, Any]] = {}
    for it in items:
        name = it.get("name", "")
        if not name.lower().endswith(".json"):
            continue
        clean_stem = re.sub(r"\s*\(\d+\)$", "", name[:-5].strip())
        mtime = parse_drive_mtime(it.get("modifiedTime", ""))
        prev = best_specs.get(clean_stem)
        if prev is None or mtime > prev["mtime"]:
            best_specs[clean_stem] = {"id": it["id"], "name": name, "mtime": mtime}

    def fetch_one(clean_stem: str, meta: Dict[str, Any]) -> bool:
        dst_j = dst_res / f"{clean_stem}.json"
        with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tf:
            tmp_p = Path(tf.name)
        try:
            gdrive_download(meta["id"], tmp_p)
            raw_txt = tmp_p.read_text(encoding="utf-8")
            json.loads(raw_txt)  # kiểm tra JSON hợp lệ
            if not dst_j.exists() or dst_j.read_text(encoding="utf-8") != raw_txt:
                tmp_p.replace(dst_j)
                return True
            return False
        finally:
            if tmp_p.exists():
                tmp_p.unlink()

    updated = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(fetch_one, st, meta) for st, meta in sorted(best_specs.items())]
        for f in concurrent.futures.as_completed(futs):
            if f.result():
                updated += 1

    for extra_j in dst_res.glob("*.json"):
        if re.search(r"\s*\(\d+\)$", extra_j.stem):
            extra_j.unlink()

    print(f"[SYNC_SPECS] total_clean={len(best_specs)}, updated={updated}")
    return len(best_specs)


def sync_task_board_state(
    drive_root: Optional[Path],
    results_folder_id: Optional[str],
    ready_lm_versions: Dict[str, int],
    ready_mb_versions: Dict[str, int],
    upload_to_drive: bool = False,
) -> Dict[str, Any]:
    """Đồng bộ trạng thái TASK_BOARD.json từ 00_STATE/results/ (kể cả REFINE_*_vN_result.json)."""
    tb_path = REPO_DIR / "state" / "TASK_BOARD.json"
    tb = json.loads(tb_path.read_text(encoding="utf-8"))

    result_names: List[str] = []
    if results_folder_id:
        result_names = [x["name"] for x in gdrive_ls_json(results_folder_id) if x.get("name", "").endswith("_result.json")]
    elif drive_root is not None:
        src_results = drive_root / "00_STATE" / "results"
        if src_results.exists():
            result_names = [p.name for p in src_results.glob("*_result.json")]

    done_task_ids: Set[str] = set()
    refine_versions: Dict[str, int] = {}
    for rname in result_names:
        stem = rname[: -len("_result.json")]
        done_task_ids.add(stem)
        m = re.match(r"^REFINE_(.+?)_v(\d+)$", stem, flags=re.IGNORECASE)
        if m:
            aid = m.group(1)
            ver = int(m.group(2))
            refine_versions[aid] = max(refine_versions.get(aid, 0), ver)

    for aid, ver in ready_lm_versions.items():
        refine_versions[aid] = max(refine_versions.get(aid, 0), int(ver))
    for aid, ver in ready_mb_versions.items():
        refine_versions[aid] = max(refine_versions.get(aid, 0), int(ver))

    for t in tb.get("tasks", []):
        tid = t.get("task_id", "")
        matched_ver = 0
        if tid in done_task_ids:
            matched_ver = max(matched_ver, 1)
        bid = t.get("block_id")
        if bid and bid in refine_versions:
            matched_ver = max(matched_ver, refine_versions[bid])
        for target_id in t.get("target_ids") or []:
            if target_id in refine_versions:
                matched_ver = max(matched_ver, refine_versions[target_id])
        if matched_ver > 0:
            if t.get("status") == "pending":
                t["status"] = "ready_for_qa"
            t["version"] = max(int(t.get("version", 0)), matched_ver)

    tb["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
    tb_json = json.dumps(tb, ensure_ascii=False, indent=2)
    tb_tmp = tb_path.with_suffix(".json.tmp")
    tb_tmp.write_text(tb_json, encoding="utf-8")
    tb_tmp.replace(tb_path)

    if upload_to_drive and drive_root is not None:
        drive_tb = drive_root / "00_STATE" / "TASK_BOARD.json"
        drive_tmp = drive_tb.with_suffix(".json.tmp")
        drive_tmp.write_text(tb_json, encoding="utf-8")
        drive_tmp.replace(drive_tb)

    return tb


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=("auto", "gdrive", "local"), default="auto")
    ap.add_argument("--drive-dir", default=str(DEFAULT_DRIVE_PROJECT))
    ap.add_argument("--push", action="store_true")
    ap.add_argument("--force", action="store_true", help="Ép tải và nén lại toàn bộ landmarks + microblocks")
    ap.add_argument("--force-microblocks", action="store_true", help="Ép tải lại Drive và rebase toàn bộ tiểu khu")
    ap.add_argument("--task-board-only", action="store_true", help="Chỉ đồng bộ TASK_BOARD.json")
    ap.add_argument("--upload-board", action="store_true", help="Ghi ngược TASK_BOARD.json lên Drive mount local")
    args = ap.parse_args()

    drive_root = Path(args.drive_dir)
    if args.source == "auto":
        use_gdrive = bool(shutil.which("gdrive")) and not drive_root.exists()
    else:
        use_gdrive = args.source == "gdrive"

    if use_gdrive and not shutil.which("gdrive"):
        raise RuntimeError("Không tìm thấy lệnh `gdrive` trên PATH")
    if not use_gdrive and not drive_root.exists():
        raise RuntimeError(f"Không thấy thư mục Drive cục bộ: {drive_root}")

    cfg = load_project_config(use_gdrive)
    tier_ids = (cfg.get("drive") or {}).get("tier_folder_ids", {})

    if args.task_board_only:
        tb = sync_task_board_state(
            None if use_gdrive else drive_root,
            tier_ids.get("00_STATE/results") if use_gdrive else None,
            {},
            {},
            upload_to_drive=args.upload_board,
        )
        counts: Dict[str, int] = {}
        for t in tb.get("tasks", []):
            s = t.get("status", "unknown")
            counts[s] = counts.get(s, 0) + 1
        print(f"SYNC_BOARD_OK: {counts} | updated_at_utc={tb.get('updated_at_utc')}")
        return

    real_dem_fn = build_real_dem_sampler(REPO_DIR)

    wi_path = REPO_DIR / "api" / "world-index.json"
    wi = json.loads(wi_path.read_text(encoding="utf-8"))
    valid_lm_ids = {x["id"] for x in wi.get("landmarks", [])}
    valid_mb_ids = {x["block_id"] for x in wi.get("microblocks", [])}

    source_map_path = REPO_DIR / "state" / "drive_sync_source_map.json"
    if source_map_path.exists():
        source_map = json.loads(source_map_path.read_text(encoding="utf-8"))
    else:
        source_map = {"landmarks": {}, "microblocks": {}}
    source_map.setdefault("landmarks", {})
    source_map.setdefault("microblocks", {})

    # 1. Đồng bộ research_1to1 JSON (chuẩn hóa bỏ ' (1)' và chọn bản mới nhất)
    dst_res = REPO_DIR / "assets" / "gis" / "research_1to1"
    if use_gdrive:
        res_fid = tier_ids.get("01_DATA_REFS/research_1to1")
        synced_specs = sync_research_specs_remote(res_fid, dst_res) if res_fid else 0
    else:
        src_res = drive_root / "01_DATA_REFS" / "research_1to1"
        dst_res.mkdir(parents=True, exist_ok=True)
        synced_specs = 0
        if src_res.exists():
            best_specs: Dict[str, Path] = {}
            for jp in sorted(src_res.glob("*.json")):
                clean_stem = re.sub(r"\s*\(\d+\)$", "", jp.stem.strip())
                prev = best_specs.get(clean_stem)
                if prev is None or jp.stat().st_mtime > prev.stat().st_mtime:
                    best_specs[clean_stem] = jp
            for clean_stem, jp in sorted(best_specs.items()):
                dst_j = dst_res / f"{clean_stem}.json"
                if not dst_j.exists() or jp.stat().st_mtime > dst_j.stat().st_mtime:
                    shutil.copy2(jp, dst_j)
                synced_specs += 1
            for extra_j in dst_res.glob("*.json"):
                if re.search(r"\s*\(\d+\)$", extra_j.stem):
                    extra_j.unlink()

    # 2. Thu thập danh sách ứng viên Landmarks & Microblocks
    dst_lm_root = REPO_DIR / "assets" / "landmarks"
    dst_mb_root = REPO_DIR / "assets" / "microblocks"
    dst_lm_root.mkdir(parents=True, exist_ok=True)
    dst_mb_root.mkdir(parents=True, exist_ok=True)

    if use_gdrive:
        lm_folder_ids = [
            tier_ids.get("02_ASSETS_3D/landmarks", ""),
            tier_ids.get("02_ASSETS_3D/landmarks/bridges", ""),
            tier_ids.get("02_ASSETS_3D/landmarks/bana_sontra_haivan", ""),
            tier_ids.get("02_ASSETS_3D/landmarks/cbd_skyscrapers", ""),
            tier_ids.get("02_ASSETS_3D/landmarks/heritage_infra", ""),
        ]
        lm_candidates = collect_remote_drive_glbs(lm_folder_ids, valid_lm_ids, max_mb=95.0, recurse_subfolders=True)
        mb_candidates = collect_remote_drive_glbs([tier_ids.get("02_ASSETS_3D/microblocks", "")], valid_mb_ids, max_mb=95.0, recurse_subfolders=False)
    else:
        lm_candidates = select_best_drive_glbs(drive_root / "02_ASSETS_3D" / "landmarks", valid_lm_ids, max_mb=95.0)
        mb_candidates = select_best_drive_glbs(drive_root / "02_ASSETS_3D" / "microblocks", valid_mb_ids, max_mb=95.0)

    def needs_sync(dst: Path, prev_rec: Dict[str, Any], cand: Dict[str, Any], force_flag: bool) -> bool:
        if force_flag or not dst.exists():
            return True
        if cand.get("file_id") and prev_rec.get("drive_file_id"):
            if prev_rec.get("drive_file_id") != cand["file_id"]:
                return True
        if prev_rec.get("source_name") != cand["source_name"]:
            return True
        if abs(float(prev_rec.get("mtime", 0.0)) - cand["mtime"]) > 1.0:
            return True
        if int(prev_rec.get("size", 0)) != cand["size"]:
            return True
        return False

    draco_jobs: List[Tuple[Path, str]] = []
    ready_lm_versions: Dict[str, int] = {}
    ready_mb_versions: Dict[str, int] = {}
    rebased_count = 0

    with tempfile.TemporaryDirectory(prefix="danang_drive_sync_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)

        # Tải song song ứng viên top-1 cần cập nhật qua gdrive
        if use_gdrive:
            dl_tasks: List[Tuple[str, Dict[str, Any], Path]] = []
            for cid, cands in sorted(lm_candidates.items()):
                dst = dst_lm_root / f"{cid}.glb"
                if needs_sync(dst, source_map["landmarks"].get(cid, {}), cands[0], args.force):
                    dl_tasks.append(("lm", cands[0], tmp_dir / "lm" / f"{cid}__{cands[0]['file_id']}.glb"))
            for cid, cands in sorted(mb_candidates.items()):
                dst = dst_mb_root / f"{cid}.glb"
                if needs_sync(dst, source_map["microblocks"].get(cid, {}), cands[0], args.force or args.force_microblocks):
                    dl_tasks.append(("mb", cands[0], tmp_dir / "mb" / f"{cid}__{cands[0]['file_id']}.glb"))

            if dl_tasks:
                print(f"[GDRIVE_DL] Downloading {len(dl_tasks)} top-version GLBs in parallel...")
                with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                    fut_map = {ex.submit(gdrive_download, cand["file_id"], p): (cand, p) for _, cand, p in dl_tasks}
                    for fut in concurrent.futures.as_completed(fut_map):
                        cand, p = fut_map[fut]
                        try:
                            fut.result()
                            cand["path"] = p
                        except Exception as e:
                            print(f"[DL_ERR] {cand['source_name']}: {e}")

        # Xử lý Landmarks
        for cid, cands in sorted(lm_candidates.items()):
            dst = dst_lm_root / f"{cid}.glb"
            prev_rec = source_map["landmarks"].get(cid, {})
            if needs_sync(dst, prev_rec, cands[0], args.force):
                picked = None
                for cand in cands:
                    tmp_dst = dst.with_suffix(".glb.sync.tmp")
                    try:
                        src_p = cand.get("path")
                        if src_p is None and use_gdrive and cand.get("file_id"):
                            src_p = gdrive_download(cand["file_id"], tmp_dir / "lm" / f"{cid}__{cand['file_id']}.glb")
                        if not src_p or not Path(src_p).exists():
                            raise RuntimeError("Thiếu tệp nguồn sau tải")
                        verify_glb_strict(Path(src_p), max_mb=95.0)
                        shutil.copy2(src_p, tmp_dst)
                        tmp_dst.replace(dst)
                        draco_jobs.append((dst, "landmark"))
                        source_map["landmarks"][cid] = {
                            "drive_file_id": cand.get("file_id"),
                            "source_name": cand["source_name"],
                            "version": cand["version"],
                            "mtime": cand["mtime"],
                            "size": cand["size"],
                        }
                        print(f"[SYNC_LM] {cid:36s} <- {cand['source_name']} (eff=v{cand['version']}, {cand['size']/1e6:.2f} MB)")
                        picked = cand
                        break
                    except Exception as e:
                        if tmp_dst.exists():
                            tmp_dst.unlink()
                        print(f"[SKIP_BAD_LM] {cand['source_name']}: {e}")
                if picked is None:
                    print(f"[WARN_LM_FAILED] Không có bản hợp lệ cho {cid}")
            ready_lm_versions[cid] = int(source_map["landmarks"].get(cid, {}).get("version", cands[0]["version"]))

        removed_lm_dups = cleanup_duplicate_asset_files(dst_lm_root, valid_lm_ids)

        # Xử lý Microblocks + DEM-Conformal Rebasing + Prune
        for cid, cands in sorted(mb_candidates.items()):
            dst = dst_mb_root / f"{cid}.glb"
            prev_rec = source_map["microblocks"].get(cid, {})
            if needs_sync(dst, prev_rec, cands[0], args.force or args.force_microblocks):
                picked = None
                for cand in cands:
                    tmp_dst = dst.with_suffix(".glb.sync.tmp")
                    try:
                        src_p = cand.get("path")
                        if src_p is None and use_gdrive and cand.get("file_id"):
                            src_p = gdrive_download(cand["file_id"], tmp_dir / "mb" / f"{cid}__{cand['file_id']}.glb")
                        if not src_p or not Path(src_p).exists():
                            raise RuntimeError("Thiếu tệp nguồn sau tải")
                        verify_glb_strict(Path(src_p), max_mb=95.0)
                        shutil.copy2(src_p, tmp_dst)
                        rb_info = rebase_microblock_glb_to_real_dem(tmp_dst, real_dem_fn)
                        verify_glb_strict(tmp_dst, max_mb=95.0)
                        tmp_dst.replace(dst)
                        rebased_count += 1
                        picked = cand
                        print(
                            f"[REBASE_MB] {cid:30s} <- {cand['source_name']} (eff=v{cand['version']}) | "
                            f"kept={rb_info['kept']} | removed={rb_info['removed']} {rb_info.get('removed_names', [])} | accs={rb_info.get('accessors_rebased', 0)}"
                        )
                        draco_jobs.append((dst, "microblock"))
                        source_map["microblocks"][cid] = {
                            "drive_file_id": cand.get("file_id"),
                            "source_name": cand["source_name"],
                            "version": cand["version"],
                            "mtime": cand["mtime"],
                            "size": cand["size"],
                        }
                        break
                    except Exception as e:
                        if tmp_dst.exists():
                            tmp_dst.unlink()
                        print(f"[SKIP_BAD_MB] {cand['source_name']}: {e}")
                if picked is None:
                    print(f"[WARN_MB_FAILED] Không có bản hợp lệ cho {cid}")
            ready_mb_versions[cid] = int(source_map["microblocks"].get(cid, {}).get("version", cands[0]["version"]))

        removed_mb_dups = cleanup_duplicate_asset_files(dst_mb_root, valid_mb_ids)

    if draco_jobs:
        compress_draco_batch(draco_jobs)
        for fp, _ in draco_jobs:
            verify_glb_strict(fp, max_mb=95.0)
            cid = fp.stem
            if cid in source_map["landmarks"]:
                source_map["landmarks"][cid]["compressed_size"] = fp.stat().st_size
            elif cid in source_map["microblocks"]:
                source_map["microblocks"][cid]["compressed_size"] = fp.stat().st_size

    source_map["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
    source_map_tmp = source_map_path.with_suffix(".json.tmp")
    source_map_tmp.write_text(json.dumps(source_map, ensure_ascii=False, indent=2), encoding="utf-8")
    source_map_tmp.replace(source_map_path)

    # 4. Cập nhật world-index.json (gắn cache-buster ?v=<sync_tag>) & TASK_BOARD.json
    sync_tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    for lm in wi.get("landmarks", []):
        lid = lm["id"]
        if lid in ready_lm_versions or (dst_lm_root / f"{lid}.glb").exists():
            lm["status"] = "ready"
            lm["glb_ready"] = True
            lm["glb_url"] = f"./assets/landmarks/{lid}.glb?v={sync_tag}"
            lm["asset_version"] = ready_lm_versions.get(lid, int(lm.get("asset_version", 1)))
            lm["foundation_skirt_m"] = compute_landmark_skirt_m(lm, real_dem_fn)
    for mb in wi.get("microblocks", []):
        bid = mb["block_id"]
        if bid in ready_mb_versions or (dst_mb_root / f"{bid}.glb").exists():
            mb["status"] = "ready"
            mb["glb_ready"] = True
            mb["glb_url"] = f"./assets/microblocks/{bid}.glb?v={sync_tag}"
            mb["asset_version"] = ready_mb_versions.get(bid, int(mb.get("asset_version", 1)))
    wi["stats"]["landmarks_ready"] = sum(1 for x in wi.get("landmarks", []) if x.get("glb_ready"))
    wi["stats"]["microblocks_ready"] = sum(1 for x in wi.get("microblocks", []) if x.get("glb_ready"))
    wi["generated_at_utc"] = datetime.now(timezone.utc).isoformat()
    wi_tmp = wi_path.with_suffix(".json.tmp")
    wi_tmp.write_text(json.dumps(wi, ensure_ascii=False, indent=2), encoding="utf-8")
    wi_tmp.replace(wi_path)

    sync_task_board_state(
        None if use_gdrive else drive_root,
        tier_ids.get("00_STATE/results") if use_gdrive else None,
        ready_lm_versions,
        ready_mb_versions,
        upload_to_drive=args.upload_board,
    )

    print(
        f"SYNC_OK: specs={synced_specs}, synced_glbs={len(draco_jobs)}, rebased_mbs={rebased_count}, "
        f"removed_dups=({removed_lm_dups},{removed_mb_dups}), "
        f"landmarks_ready={wi['stats']['landmarks_ready']}, microblocks_ready={wi['stats']['microblocks_ready']}"
    )

    if args.push:
        subprocess.run(["git", "-C", str(REPO_DIR), "add", "-A"], check=True)
        st = subprocess.run(["git", "-C", str(REPO_DIR), "status", "--porcelain"], capture_output=True, text=True)
        if st.stdout.strip():
            subprocess.run(["git", "-C", str(REPO_DIR), "commit", "-m", "Sync 1:1 assets & research from Google Drive workers"], check=True)
            subprocess.run(["git", "-C", str(REPO_DIR), "push", "origin", "main"], check=True)
            print("PUSH_OK")
        else:
            print("NO_CHANGES_TO_PUSH")


if __name__ == "__main__":
    main()

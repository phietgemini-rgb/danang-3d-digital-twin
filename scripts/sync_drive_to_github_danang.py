# -*- coding: utf-8 -*-
"""
Đồng bộ kết quả 1:1 mới từ không gian cộng tác Google Drive (DANANG_3D_DIGITAL_TWIN)
sang repo GitHub local, thực hiện DEM-Conformal Rebasing cho 10 tiểu khu lên địa hình thật,
tính độ sâu bệ móng cho công trình trên sườn dốc, kiểm định GLB, nén Draco,
cập nhật api/world-index.json + TASK_BOARD.json, và đẩy lên GitHub Pages (tùy chọn --push).
"""

from __future__ import annotations

import argparse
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

REPO_DIR = Path(r"D:\MAA\DANANG_TERRAIN_3D\danang-3d-digital-twin")
DEFAULT_DRIVE_PROJECT = Path(r"I:\My Drive\02 JOB\02 WORKING\VIBE CODE\DANANG_3D_DIGITAL_TWIN")
DRACO_WORKER = REPO_DIR / "scripts" / "draco_compress_worker.mjs"
TOOLS_NM = r"D:\MAA\HCMC_3D_DIGITAL_TWIN\tools_env\node_modules"

LAT0 = 16.1050
LON0 = 108.1500
R_EARTH = 6378137.0
COS_LAT0 = math.cos(math.radians(LAT0))
MX0 = R_EARTH * math.radians(LON0)
MY0 = R_EARTH * math.log(math.tan(math.pi / 4.0 + math.radians(LAT0) / 2.0))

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

NON_SEA_OBJECT_TOKENS = {
    "SEAWALL", "SEAGULL", "SEAFRONT", "SEATING", "SEASIDE",
    "GLASS", "HOTEL", "TOWER", "YACHT", "SUPERYACHT", "SAIL", "SLOOP",
    "PIER", "BOAT", "CANOPY", "PALM", "UMBRELLA", "CABANA", "POLE", "POLES",
    "PARASAIL", "REGATTA", "REVETMENT", "STEPPED", "BEACH", "SAND",
    "BRIDGE", "CRANE", "SHIP", "CONCRETE", "ROCK", "TETRAPOD", "TETRAPODS",
    "BOLLARD", "FENDER", "TERMINAL", "CONCOURSE", "COLUMN", "COLUMNS",
    "RADAR", "JETBRIDGE", "JETBRIDGES", "BUOY", "BUOYS", "RIPRAP",
    "PROMENADE", "PLAZA", "PAVILION", "BUILDING", "VILLAGE",
    "TIMBER", "APTS", "INFRA", "POOL", "FOUNTAIN", "KOI", "LOTUS", "MOAT",
    "STREAM", "LAKE", "RIVER", "COCO", "HAN",
}

EXACT_SEA_PHRASES = (
    "BAY_WATER", "EAST_SEA_OCEAN", "EAST_SEA_WATER", "WATER_EAST_SEA",
    "WATER_DANANG_BAY", "WATER_NON_NUOC_SEA", "WATER_LIEN_CHIEU_BAY",
    "WATER_BAI_BUT", "MAT_WATER_BAIBUT", "BAIBAC_EMERALD_BAY_WATER",
    "DEEP_SEA_WATER", "DEEPWATERBASIN", "WATER_SEA_MUI_NGHE_OCEAN",
)

SEA_WATER_PRIMITIVE_KEYS = EXACT_SEA_PHRASES + ("SEA", "OCEAN")
LANDMARK_SEA_PRIMITIVE_KEYS = SEA_WATER_PRIMITIVE_KEYS


def is_sea_water_primitive(
    mesh_name: str, mat_name: str, prim_count: int, sea_phrases: Tuple[str, ...] = EXACT_SEA_PHRASES
) -> bool:
    """Nhận diện chính xác primitive mặt biển giả ở mức token, tránh cắt nhầm SEAGULL/SEAWALL/du thuyền."""
    mn = (mesh_name or "").upper()
    mt = (mat_name or "").upper()
    # Với mesh đa vật liệu (nhiều primitive), định danh thuộc về tên vật liệu của primitive đó
    if prim_count > 1 and mt and mt not in ("MATERIAL", "DEFAULT", "NONE"):
        target = mt
    elif mt and mt not in ("MATERIAL", "DEFAULT", "NONE"):
        target = f"{mn} {mt}"
    else:
        target = mn
    tokens = set(re.findall(r"[A-Z0-9]+", target))
    if tokens & NON_SEA_OBJECT_TOKENS:
        if not any(p in target for p in (
            "WATER_DANANG_BAY", "WATER_LIEN_CHIEU_BAY", "WATER_BAI_BUT",
            "MAT_WATER_BAIBUT", "BAIBAC_EMERALD_BAY_WATER", "DEEP_SEA_WATER", "DEEPWATERBASIN"
        )):
            return False
    if any(p in target for p in sea_phrases):
        return True
    if "SEA" in tokens or "OCEAN" in tokens:
        return True
    return False

ZERO_SKIRT_LANDMARK_IDS = {
    "cau_vang_bana",
    "cang_lien_chieu",
    "cang_tien_sa_hai_dang_son_tra",
    "intercontinental_son_tra",
    "chua_quan_the_am_hoa_hai",
}

STEEP_MOUNTAIN_LANDMARK_IDS = {
    "lang_phap_bana",
    "lau_dai_mat_trang_bana",
    "cap_treo_bana",
    "chua_linh_ung_son_tra",
    "hai_van_quan",
    "dinh_ban_co_tram_rada",
    "ngu_hanh_son_thuy_son",
    "ham_hai_van_cua_nam",
}

# Góc xoay trục dài 6 cầu Sông Hàn (độ) đo thực tế từ trục dài GLB (+X = 0 deg) so với ảnh vệ tinh T_E01_N00/T_E01_S01
HAN_BRIDGE_YAW_DEG = {
    "cau_thuan_phuoc": 26.8,
    "cau_tuyen_son": 10.0,
    "cau_song_han": 7.9,
    "cau_tran_thi_ly": 6.6,
    "cau_nguyen_van_troi": 6.0,
    "cau_rong": 2.7,
}


def latlon_to_xz(lat: float, lon: float) -> Tuple[float, float]:
    mx = R_EARTH * math.radians(lon)
    my = R_EARTH * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return (mx - MX0) * COS_LAT0, -(my - MY0) * COS_LAT0


def xz_to_latlon(x: float, z: float) -> Tuple[float, float]:
    mx = x / COS_LAT0 + MX0
    my = -z / COS_LAT0 + MY0
    lon = math.degrees(mx / R_EARTH)
    lat = math.degrees(2.0 * math.atan(math.exp(my / R_EARTH)) - math.pi / 2.0)
    return lat, lon


def parse_glb_raw(path: Path) -> Tuple[Dict[str, Any], bytearray]:
    raw = path.read_bytes()
    if len(raw) < 28 or raw[:4] != b"glTF":
        raise ValueError(f"{path.name} sai header glTF")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    if jtype != 0x4E4F534A:
        raise ValueError(f"{path.name} thiếu JSON chunk")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, b_off)
    if btype != 0x004E4942:
        raise ValueError(f"{path.name} thiếu BIN chunk")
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


def append_vec3_accessor(gltf: Dict[str, Any], bin_buf: bytearray, pts: np.ndarray) -> int:
    """Tạo bufferView + accessor VEC3 float32 mới ở cuối bin_buf."""
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    pts32 = np.asarray(pts, dtype=np.float32)
    raw_bytes = pts32.tobytes()
    off = len(bin_buf)
    bin_buf.extend(raw_bytes)
    bv_idx = len(gltf.setdefault("bufferViews", []))
    gltf["bufferViews"].append({
        "buffer": 0,
        "byteOffset": off,
        "byteLength": len(raw_bytes),
        "target": 34962,
    })
    acc_idx = len(gltf.setdefault("accessors", []))
    gltf["accessors"].append({
        "bufferView": bv_idx,
        "componentType": 5126,
        "count": int(pts32.shape[0]),
        "type": "VEC3",
        "min": [float(pts32[:, 0].min()), float(pts32[:, 1].min()), float(pts32[:, 2].min())],
        "max": [float(pts32[:, 0].max()), float(pts32[:, 1].max()), float(pts32[:, 2].max())],
    })
    return acc_idx


def append_indices_accessor(gltf: Dict[str, Any], bin_buf: bytearray, idx: np.ndarray) -> int:
    """Tạo bufferView + accessor SCALAR indices mới ở cuối bin_buf."""
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    idx1d = np.asarray(idx, dtype=np.int64).ravel()
    max_v = int(idx1d.max()) if len(idx1d) else 0
    if max_v <= 65535:
        arr = idx1d.astype(np.uint16)
        ctype = 5123
    else:
        arr = idx1d.astype(np.uint32)
        ctype = 5125
    raw_bytes = arr.tobytes()
    off = len(bin_buf)
    bin_buf.extend(raw_bytes)
    bv_idx = len(gltf.setdefault("bufferViews", []))
    gltf["bufferViews"].append({
        "buffer": 0,
        "byteOffset": off,
        "byteLength": len(raw_bytes),
        "target": 34963,
    })
    acc_idx = len(gltf.setdefault("accessors", []))
    gltf["accessors"].append({
        "bufferView": bv_idx,
        "componentType": ctype,
        "count": int(len(arr)),
        "type": "SCALAR",
    })
    return acc_idx


def verify_glb_header_fast(path: Path, max_mb: float = 24.0) -> Dict[str, Any]:
    """Kiểm tra nhanh header + JSON chunk của GLB trên Drive mà không đọc toàn bộ BIN chunk."""
    sz = path.stat().st_size
    if sz < 28:
        raise ValueError(f"{path.name} kích thước quá nhỏ ({sz} B)")
    if sz > max_mb * 1e6:
        raise ValueError(f"{path.name} vượt quá {max_mb} MB ({sz/1e6:.2f} MB)")
    with path.open("rb") as f:
        hdr = f.read(20)
        if len(hdr) < 20 or hdr[:4] != b"glTF":
            raise ValueError(f"{path.name} sai header glTF")
        jlen, jtype = struct.unpack_from("<II", hdr, 12)
        if jtype != 0x4E4F534A or jlen <= 2 or 20 + jlen + 8 > sz:
            raise ValueError(f"{path.name} thiếu hoặc hỏng JSON chunk")
        jbytes = f.read(jlen)
        bhdr = f.read(8)
        if len(bhdr) < 8:
            raise ValueError(f"{path.name} thiếu BIN header")
        blen, btype = struct.unpack_from("<II", bhdr, 0)
        if btype != 0x004E4942 or 20 + jlen + 8 + blen > sz + 4:
            raise ValueError(f"{path.name} thiếu hoặc hỏng BIN chunk")
    gltf = json.loads(jbytes.decode("utf-8"))
    return {"bytes": sz, "meshes": len(gltf.get("meshes", [])), "images": len(gltf.get("images", []))}


def verify_glb_basic(path: Path, max_mb: float = 24.0) -> Dict[str, Any]:
    sz = path.stat().st_size
    if sz > max_mb * 1e6:
        raise ValueError(f"{path.name} vượt quá {max_mb} MB ({sz/1e6:.2f} MB)")
    raw = path.read_bytes()
    if len(raw) < 28 or raw[:4] != b"glTF":
        raise ValueError(f"{path.name} sai header glTF")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    if jtype != 0x4E4F534A:
        raise ValueError(f"{path.name} thiếu JSON chunk")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, b_off)
    if btype != 0x004E4942 or b_off + 8 + blen > len(raw):
        raise ValueError(f"{path.name} thiếu hoặc cắt cụt BIN chunk")
    return {"bytes": sz, "meshes": len(gltf.get("meshes", [])), "images": len(gltf.get("images", []))}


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

    # Lấp ô trống bằng giãn nở trung bình 4-hướng tới khi phủ kín lưới 64x64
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

    # Hợp nhất các đỉnh thẳng đứng trùng tọa độ mặt bằng (độ chia 25cm)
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


def _get_prim_ymin_ymax(
    gltf: Dict[str, Any], bin_buf: bytearray, pr: Dict[str, Any]
) -> Tuple[float, float, Optional[np.ndarray]]:
    pi = pr.get("attributes", {}).get("POSITION")
    if pi is None:
        return 1e9, -1e9, None
    acc = gltf["accessors"][pi]
    if "min" in acc and "max" in acc:
        return float(acc["min"][1]), float(acc["max"][1]), None
    pts = read_pos_acc_vec3(gltf, bin_buf, pi)
    return float(pts[:, 1].min()), float(pts[:, 1].max()), pts


def _prune_sea_water_primitives(
    gltf: Dict[str, Any],
    bin_buf: bytearray,
    sea_keys: Tuple[str, ...],
    remove_terrain_meshes: bool = False,
) -> Tuple[List[str], List[str], int]:
    """Lọc bỏ mặt biển giả (y <= 0.65) ở cấp primitive hoặc tam giác, bảo toàn hồ/suối trên cao."""
    meshes = gltf.get("meshes", [])
    mats = gltf.get("materials", [])
    remove_mesh_indices: Set[int] = set()
    kept_names: List[str] = []
    removed_names: List[str] = []
    pruned_prims = 0

    for m_idx, m in enumerate(meshes):
        mname_raw = m.get("name") or ""
        mname = mname_raw.upper()
        if remove_terrain_meshes and "TERRAIN" in mname:
            remove_mesh_indices.add(m_idx)
            m["primitives"] = []
            removed_names.append(mname_raw)
            continue

        prims = m.get("primitives", [])
        new_prims: List[Dict[str, Any]] = []
        for pr in prims:
            mat_idx = pr.get("material")
            mat_name_raw = ""
            if mat_idx is not None and 0 <= int(mat_idx) < len(mats):
                mat_name_raw = mats[int(mat_idx)].get("name") or ""
            mat_name = mat_name_raw.upper()

            has_sea_key = is_sea_water_primitive(mname, mat_name, len(prims))
            if has_sea_key:
                ymin, ymax, pts_cached = _get_prim_ymin_ymax(gltf, bin_buf, pr)
                if ymax <= 0.65:
                    pruned_prims += 1
                    removed_names.append(f"{mname_raw}/{mat_name_raw}".strip("/"))
                    continue
                if ymin <= 0.65 < ymax:
                    # Tách/loại riêng các tam giác mặt biển y <= 0.65, giữ hồ/suối trên cao y > 0.65
                    pi = pr.get("attributes", {}).get("POSITION")
                    if pi is not None:
                        pts = pts_cached if pts_cached is not None else read_pos_acc_vec3(gltf, bin_buf, pi)
                        ii = pr.get("indices")
                        idx = read_indices_1d(gltf, bin_buf, ii) if ii is not None else np.arange(pts.shape[0], dtype=np.int64)
                        n_tri = len(idx) // 3
                        if n_tri > 0:
                            tris = idx[: n_tri * 3].reshape(n_tri, 3)
                            tri_ymax = pts[tris, 1].max(axis=1)
                            keep_mask = tri_ymax > 0.65
                            if not np.any(keep_mask):
                                pruned_prims += 1
                                removed_names.append(f"{mname_raw}/{mat_name_raw}".strip("/"))
                                continue
                            if not np.all(keep_mask):
                                kept_idx = tris[keep_mask].ravel()
                                pr["indices"] = append_indices_accessor(gltf, bin_buf, kept_idx)
                                pruned_prims += 1
                                removed_names.append(f"{mname_raw}/{mat_name_raw}[sea_tris]".strip("/"))
            new_prims.append(pr)

        m["primitives"] = new_prims
        if not new_prims:
            remove_mesh_indices.add(m_idx)
            if mname_raw not in removed_names:
                removed_names.append(mname_raw)
        else:
            kept_names.append(mname_raw)

    if remove_mesh_indices:
        nodes = gltf.get("nodes", [])
        removed_node_indices: Set[int] = set()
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

    return kept_names, removed_names, pruned_prims


def clean_landmark_sea_zfighting(glb_path: Path) -> Dict[str, Any]:
    """Loại bỏ mặt biển giả (y <= 0.65) gây Z-fighting trong Landmark, giữ sườn núi/kè cục bộ."""
    gltf, bin_buf = parse_glb_raw(glb_path)
    kept_names, removed_names, pruned_prims = _prune_sea_water_primitives(
        gltf, bin_buf, LANDMARK_SEA_PRIMITIVE_KEYS, remove_terrain_meshes=False
    )
    if pruned_prims > 0:
        write_glb_raw(glb_path, gltf, bin_buf)
    return {"kept": len(kept_names), "removed_prims": pruned_prims, "removed_names": removed_names}


def rebase_microblock_glb_to_real_dem(
    glb_path: Path,
    real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray],
    target_center_xz: Optional[Tuple[float, float]] = None,
) -> Dict[str, Any]:
    """Chuẩn hóa Local Origin (nếu lệch), gỡ TERRAIN_MB & mặt biển giả, rồi chiếu lên DEM thật."""
    gltf, bin_buf = parse_glb_raw(glb_path)
    meshes = gltf.get("meshes", [])
    terr_meshes = [m for m in meshes if "TERRAIN" in (m.get("name") or "").upper()]
    if not terr_meshes:
        return {"kept": len(meshes), "removed": 0, "reason": "NO_TERRAIN_MB", "origin_shift_m": 0.0}

    # Tính tâm (cx, cz) của TERRAIN_MB_* trước khi xây mb_dem_fn
    terr_accs: Set[int] = set()
    terr_pts_list: List[np.ndarray] = []
    for tm in terr_meshes:
        for pr in tm.get("primitives", []):
            pi = pr.get("attributes", {}).get("POSITION")
            if pi is not None and pi not in terr_accs:
                terr_accs.add(pi)
                terr_pts_list.append(read_pos_acc_vec3(gltf, bin_buf, pi))
    terr_all = np.vstack(terr_pts_list)
    cx = float(0.5 * (terr_all[:, 0].min() + terr_all[:, 0].max()))
    cz = float(0.5 * (terr_all[:, 2].min() + terr_all[:, 2].max()))

    origin_shift_m = 0.0
    if target_center_xz is not None:
        tx, tz = float(target_center_xz[0]), float(target_center_xz[1])
        if math.hypot(cx - tx, cz - tz) > 150.0 and math.hypot(cx, cz) < 250.0:
            dx = tx - cx
            dz = tz - cz
            shifted_accs: Set[int] = set()
            for m in meshes:
                for pr in m.get("primitives", []):
                    pi = pr.get("attributes", {}).get("POSITION")
                    if pi is not None and pi not in shifted_accs:
                        shifted_accs.add(pi)
                        pts = read_pos_acc_vec3(gltf, bin_buf, pi)
                        pts[:, 0] += dx
                        pts[:, 2] += dz
                        write_pos_acc_vec3(gltf, bin_buf, pi, pts)
            origin_shift_m = round(math.hypot(dx, dz), 2)

    mb_dem_fn = build_mb_dem_sampler(gltf, bin_buf, terr_meshes)

    kept_names, removed_names, pruned_prims = _prune_sea_water_primitives(
        gltf, bin_buf, SEA_WATER_PRIMITIVE_KEYS, remove_terrain_meshes=True
    )

    # Kiểm tra & tách POSITION accessor nếu dùng chung giữa primitive follow và primitive công trình
    mats = gltf.get("materials", [])
    acc_prim_groups: Dict[int, Dict[str, List[Tuple[Dict[str, Any], str]]]] = {}
    for m in meshes:
        mname = (m.get("name") or "").upper()
        if "TERRAIN" in mname:
            continue
        for pr in m.get("primitives", []):
            pi = pr.get("attributes", {}).get("POSITION")
            if pi is None:
                continue
            mat_idx = pr.get("material")
            mat_name = (mats[int(mat_idx)].get("name") or "").upper() if (mat_idx is not None and 0 <= int(mat_idx) < len(mats)) else ""
            comb = f"{mname} {mat_name}"
            is_follow = any(k in comb for k in TERRAIN_FOLLOW_KEYS)
            grp = "follow" if is_follow else "comp"
            acc_prim_groups.setdefault(pi, {"follow": [], "comp": []})[grp].append((pr, comb))

    split_accs = 0
    for pi, grps in list(acc_prim_groups.items()):
        if grps["follow"] and grps["comp"]:
            # Nhân bản POSITION accessor riêng cho nhóm công trình để không bị xé vỡ
            pts_copy = read_pos_acc_vec3(gltf, bin_buf, pi)
            new_pi = append_vec3_accessor(gltf, bin_buf, pts_copy)
            for pr, _ in grps["comp"]:
                pr["attributes"]["POSITION"] = new_pi
            split_accs += 1

    # Gom primitive theo POSITION accessor sau khi tách để chỉnh đúng 1 lần mỗi accessor
    acc_usage: Dict[int, Dict[str, Any]] = {}
    for m in meshes:
        mname = (m.get("name") or "").upper()
        if "TERRAIN" in mname:
            continue
        for pr in m.get("primitives", []):
            pi = pr.get("attributes", {}).get("POSITION")
            if pi is None:
                continue
            mat_idx = pr.get("material")
            mat_name = (mats[int(mat_idx)].get("name") or "").upper() if (mat_idx is not None and 0 <= int(mat_idx) < len(mats)) else ""
            comb = f"{mname} {mat_name}"
            is_follow = any(k in comb for k in TERRAIN_FOLLOW_KEYS)
            slot = acc_usage.setdefault(pi, {"follow": is_follow, "nm": comb, "indices_list": []})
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
    return {
        "kept": len(kept_names),
        "removed": len(removed_names),
        "pruned_prims": pruned_prims,
        "removed_names": removed_names,
        "accessors_rebased": len(acc_usage),
        "origin_shift_m": origin_shift_m,
        "split_accs": split_accs,
    }


def parse_canonical_asset(stem: str) -> Tuple[str, int]:
    """Chuẩn hóa tên tài sản từ Drive: tách hậu tố trùng ' (1)' và phiên bản '_v2'."""
    s = re.sub(r"\s*\(\d+\)$", "", stem.strip())
    m = re.search(r"_v(\d+)$", s)
    ver = int(m.group(1)) if m else 1
    if m:
        s = s[: m.start()]
    return s, ver


def scan_latest_report_versions(drive_root: Path) -> Dict[str, int]:
    """Quét reports/REFINE_<cid>_v<N>_report.json để lấy phiên bản thực tế mới nhất (v16/v17)."""
    rep_dir = drive_root / "04_QA_BUILDS" / "reports"
    versions: Dict[str, int] = {}
    if not rep_dir.exists():
        return versions
    for rp in rep_dir.glob("REFINE_*_v*_report.json"):
        m = re.match(r"^REFINE_(.+)_v(\d+)_report\.json$", rp.name)
        if m:
            cid, ver = m.group(1), int(m.group(2))
            if ver > versions.get(cid, 0):
                versions[cid] = ver
    return versions


def select_best_drive_glbs(
    src_root: Path, valid_ids: Set[str], max_mb: float = 24.0
) -> Dict[str, List[Dict[str, Any]]]:
    """Gom ứng viên GLB hợp lệ theo canonical_id, sắp xếp giảm dần theo (mtime, version, size) trước rồi mới verify header top-3 để tránh stream toàn bộ bản cũ trên Drive."""
    raw_grouped: Dict[str, List[Dict[str, Any]]] = {}
    if not src_root.exists():
        return raw_grouped
    for gp in sorted(src_root.rglob("*.glb")):
        cid, ver = parse_canonical_asset(gp.stem)
        if cid not in valid_ids:
            continue
        try:
            st = gp.stat()
        except Exception:
            continue
        if st.st_size < 28 or st.st_size > max_mb * 1e6:
            continue
        raw_grouped.setdefault(cid, []).append({
            "canonical_id": cid,
            "version": ver,
            "mtime": float(st.st_mtime),
            "size": int(st.st_size),
            "path": gp,
            "source_name": gp.name,
        })
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for cid, items in raw_grouped.items():
        items.sort(key=lambda x: (x["mtime"], x["version"], x["size"]), reverse=True)
        good: List[Dict[str, Any]] = []
        for cand in items[:4]:
            try:
                cand["info"] = verify_glb_header_fast(cand["path"], max_mb=max_mb)
                good.append(cand)
                break  # Đã có bản mới nhất hợp lệ
            except Exception as e:
                print(f"[SKIP_BAD_GLB] {cand['source_name']}: {e}", flush=True)
        if good:
            grouped[cid] = good
    return grouped


def cleanup_duplicate_asset_files(dst_root: Path, valid_ids: Set[str]) -> int:
    """Xóa mọi tệp GLB thừa (*_v2.glb, * (1).glb...) trong thư mục tài sản web."""
    removed = 0
    if not dst_root.exists():
        return 0
    for gp in dst_root.glob("*.glb"):
        if gp.stem not in valid_ids:
            gp.unlink()
            removed += 1
    return removed


def compress_draco_batch(files: List[Any], force: bool = True) -> None:
    if not files or not DRACO_WORKER.exists() or not shutil.which("node"):
        return
    jobs = []
    for item in files:
        if isinstance(item, tuple):
            fp, kind = item
        else:
            fp, kind = item, "landmark"
        jobs.append({"filePath": str(fp), "kind": kind, "force": force})
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
        json.dump(jobs, tf)
        jpath = tf.name
    try:
        env = dict(os.environ)
        env["HCMC_TOOLS_NODE_MODULES"] = TOOLS_NM
        proc = subprocess.run(["node", str(DRACO_WORKER), jpath], check=True, env=env, capture_output=True, text=True, encoding="utf-8")
        if proc.stdout.strip():
            try:
                res_list = json.loads(proc.stdout.strip().splitlines()[-1])
                ok_cnt = sum(1 for r in res_list if r.get("ok") and not r.get("skipped"))
                skip_cnt = sum(1 for r in res_list if r.get("skipped"))
                err_items = [r for r in res_list if not r.get("ok")]
                print(f"[DRACO_BATCH] compressed={ok_cnt}, skipped={skip_cnt}, errors={len(err_items)}")
                for er in err_items:
                    print(f"  [DRACO_ERR] {er.get('filePath')}: {er.get('error')}")
            except Exception:
                pass
    finally:
        if os.path.exists(jpath):
            os.remove(jpath)


def apply_landmark_geo_fixes(wi: Dict[str, Any], real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray]) -> Dict[str, Dict[str, Any]]:
    """Tự dò thực địa và sửa tọa độ/cao độ ven biển & chân núi cho 4 landmark, tính lại lat/lon nghịch."""
    mb_thuan_phuoc_x_max = 7077.47
    for mb in wi.get("microblocks", []):
        if mb.get("block_id") == "MB_DN_THUAN_PHUOC_WEST":
            b = mb.get("bounds") or {}
            mb_thuan_phuoc_x_max = float(b.get("x_max", mb_thuan_phuoc_x_max))

    fixes: Dict[str, Dict[str, Any]] = {}

    # 1. cang_lien_chieu: quanh lat=16.1365, lon=108.1360 (real_dem <= 0.5m)
    best = None
    for lat in np.linspace(16.1355, 16.1380, 26):
        for lon in np.linspace(108.1350, 108.1375, 26):
            x, z = latlon_to_xz(float(lat), float(lon))
            d = float(real_dem_fn(x, z))
            if d <= 0.5:
                score = abs(lat - 16.1365) + abs(lon - 108.1360)
                if best is None or score < best[0]:
                    best = (score, x, z, d)
    if best:
        rx, rz = round(best[1], 2), round(best[2], 2)
        rlat, rlon = xz_to_latlon(rx, rz)
        fixes["cang_lien_chieu"] = {"x": rx, "z": rz, "lat": round(rlat, 6), "lon": round(rlon, 6), "ground_y": 0.05, "dem": round(best[3], 2)}

    # 2. cang_tien_sa_hai_dang_son_tra: quanh lat=16.120..16.123, lon=108.219..108.222, tránh đè MB_DN_THUAN_PHUOC_WEST
    best = None
    for lat in np.linspace(16.1200, 16.1230, 31):
        for lon in np.linspace(108.2190, 108.2220, 31):
            x, z = latlon_to_xz(float(lat), float(lon))
            if x <= mb_thuan_phuoc_x_max + 130.0:
                continue
            d = float(real_dem_fn(x, z))
            if d <= 1.5:
                score = abs(d - 0.5) + abs(lat - 16.1207) * 50.0 + abs(lon - 108.2210) * 50.0
                if best is None or score < best[0]:
                    best = (score, x, z, d)
    if best:
        rx, rz = round(best[1], 2), round(best[2], 2)
        rlat, rlon = xz_to_latlon(rx, rz)
        fixes["cang_tien_sa_hai_dang_son_tra"] = {"x": rx, "z": rz, "lat": round(rlat, 6), "lon": round(rlon, 6), "ground_y": 0.05, "dem": round(best[3], 2)}

    # 3. intercontinental_son_tra: quanh lat=16.1225..16.1245, lon=108.3080..108.3115 (real_dem in [0.5, 10.0]m)
    best = None
    for lat in np.linspace(16.1225, 16.1245, 25):
        for lon in np.linspace(108.3080, 108.3115, 36):
            x, z = latlon_to_xz(float(lat), float(lon))
            d = float(real_dem_fn(x, z))
            if 0.5 <= d <= 10.0:
                score = abs(d - 4.5) + abs(lat - 16.1235) * 40.0 + abs(lon - 108.3095) * 40.0
                if best is None or score < best[0]:
                    best = (score, x, z, d)
    if best:
        rx, rz = round(best[1], 2), round(best[2], 2)
        rlat, rlon = xz_to_latlon(rx, rz)
        fixes["intercontinental_son_tra"] = {"x": rx, "z": rz, "lat": round(rlat, 6), "lon": round(rlon, 6), "ground_y": round(best[3], 2), "dem": round(best[3], 2)}

    # 4. chua_quan_the_am_hoa_hai: quanh lat=16.0005..16.0018, lon=108.2528..108.2548 (real_dem in [1.0, 6.0]m)
    best = None
    for lat in np.linspace(16.0005, 16.0018, 25):
        for lon in np.linspace(108.2528, 108.2548, 25):
            x, z = latlon_to_xz(float(lat), float(lon))
            d = float(real_dem_fn(x, z))
            if 1.0 <= d <= 6.0:
                score = abs(d - 3.5) + abs(lat - 16.0011) * 40.0 + abs(lon - 108.2540) * 40.0
                if best is None or score < best[0]:
                    best = (score, x, z, d)
    if best:
        rx, rz = round(best[1], 2), round(best[2], 2)
        rlat, rlon = xz_to_latlon(rx, rz)
        fixes["chua_quan_the_am_hoa_hai"] = {"x": rx, "z": rz, "lat": round(rlat, 6), "lon": round(rlon, 6), "ground_y": round(best[3], 2), "dem": round(best[3], 2)}

    for lm in wi.get("landmarks", []):
        lid = lm["id"]
        if lid in fixes:
            fx = fixes[lid]
            lm["x"] = fx["x"]
            lm["z"] = fx["z"]
            lm["lat"] = fx["lat"]
            lm["lon"] = fx["lon"]
            lm["ground_y"] = fx["ground_y"]
            lm["foundation_skirt_m"] = 0.0
    return fixes


def compute_landmark_skirt_m(lm: Dict[str, Any], real_dem_fn: Callable[[np.ndarray, np.ndarray], np.ndarray]) -> float:
    lid = lm.get("id", "")
    if lm.get("category") == "bridges" or lid in ZERO_SKIRT_LANDMARK_IDS:
        return 0.0
    cx = float(lm["x"])
    cz = float(lm["z"])
    gy = float(lm.get("ground_y", 0.0))
    spans = lm.get("span_m") or [80.0, 80.0]
    span_max = max(float(spans[0]), float(spans[1]))

    # Kiểm tra độ chênh DEM vùng lõi 0.60 * span
    r_core = 0.5 * 0.60 * span_max
    c_xs, c_zs = [], []
    for dx in (-r_core, 0.0, r_core):
        for dz in (-r_core, 0.0, r_core):
            c_xs.append(cx + dx)
            c_zs.append(cz + dz)
    core_dems = real_dem_fn(np.array(c_xs), np.array(c_zs))
    core_drop = gy - float(np.min(core_dems))
    core_relief = float(np.max(core_dems) - np.min(core_dems))
    if core_relief <= 8.0 and core_drop <= 8.0:
        return 0.0

    # Cụm núi dốc: lấy mẫu trên bán kính 0.65 * span, giới hạn round(min(drop_m + 3.0, 42.0), 1)
    r_eval = (0.65 * span_max) if lid in STEEP_MOUNTAIN_LANDMARK_IDS else (0.5 * span_max)
    e_xs, e_zs = [], []
    for dx in (-r_eval, 0.0, r_eval):
        for dz in (-r_eval, 0.0, r_eval):
            e_xs.append(cx + dx)
            e_zs.append(cz + dz)
    min_dem = float(np.min(real_dem_fn(np.array(e_xs), np.array(e_zs))))
    drop_m = gy - min_dem
    if drop_m <= 2.5:
        return 0.0
    if lid in STEEP_MOUNTAIN_LANDMARK_IDS:
        return round(min(drop_m + 3.0, 42.0), 1)
    return round(min(drop_m + 3.0, 42.0), 1)


def sync_task_board_state(drive_root: Path) -> Dict[str, Any]:
    """Đồng bộ trạng thái TASK_BOARD.json giữa Local và Drive từ 00_STATE/results/."""
    src_results = drive_root / "00_STATE" / "results"
    tb_path = REPO_DIR / "state" / "TASK_BOARD.json"
    tb = json.loads(tb_path.read_text(encoding="utf-8"))
    if src_results.exists():
        done_ids = {p.name[:-len("_result.json")] for p in src_results.glob("*_result.json")}
        for t in tb.get("tasks", []):
            if t["task_id"] in done_ids:
                if t.get("status") == "pending":
                    t["status"] = "ready_for_qa"
                    t["version"] = max(int(t.get("version", 0)), 1)
                elif t.get("status") == "ready_for_qa":
                    t["version"] = max(int(t.get("version", 0)), 1)
        tb["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
        tb_json = json.dumps(tb, ensure_ascii=False, indent=2)
        tb_tmp = tb_path.with_suffix(".json.tmp")
        tb_tmp.write_text(tb_json, encoding="utf-8")
        tb_tmp.replace(tb_path)

        drive_tb = drive_root / "00_STATE" / "TASK_BOARD.json"
        drive_tmp = drive_tb.with_suffix(".json.tmp")
        drive_tmp.write_text(tb_json, encoding="utf-8")
        drive_tmp.replace(drive_tb)
    return tb


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--drive-dir", default=str(DEFAULT_DRIVE_PROJECT))
    ap.add_argument("--push", action="store_true")
    ap.add_argument("--force-microblocks", action="store_true", help="Ép copy lại bản Drive và rebase lại toàn bộ 22 tiểu khu")
    ap.add_argument("--force-landmarks", action="store_true", help="Ép copy và xử lý lại toàn bộ 36 landmarks")
    ap.add_argument("--task-board-only", action="store_true", help="Chỉ đồng bộ TASK_BOARD.json giữa Local và Drive")
    args = ap.parse_args()

    drive_root = Path(args.drive_dir)
    if not drive_root.exists():
        raise RuntimeError(f"Không thấy thư mục Drive: {drive_root}")

    if args.task_board_only:
        tb = sync_task_board_state(drive_root)
        counts: Dict[str, int] = {}
        for t in tb.get("tasks", []):
            s = t.get("status", "unknown")
            counts[s] = counts.get(s, 0) + 1
        print(f"SYNC_BOARD_OK: {counts} | updated_at_utc={tb.get('updated_at_utc')}")
        return

    real_dem_fn = build_real_dem_sampler(REPO_DIR)
    report_versions = scan_latest_report_versions(drive_root)

    wi_path = REPO_DIR / "api" / "world-index.json"
    wi = json.loads(wi_path.read_text(encoding="utf-8"))
    geo_fixes = apply_landmark_geo_fixes(wi, real_dem_fn)
    valid_lm_ids = {x["id"] for x in wi.get("landmarks", [])}
    mb_by_id = {x["block_id"]: x for x in wi.get("microblocks", [])}
    valid_mb_ids = set(mb_by_id.keys())

    source_map_path = REPO_DIR / "state" / "drive_sync_source_map.json"
    if source_map_path.exists():
        source_map = json.loads(source_map_path.read_text(encoding="utf-8"))
    else:
        source_map = {"landmarks": {}, "microblocks": {}}
    source_map.setdefault("landmarks", {})
    source_map.setdefault("microblocks", {})

    # 1. Đồng bộ research_1to1 JSON (chuẩn hóa bỏ ' (1)' và chọn bản mới nhất)
    src_res = drive_root / "01_DATA_REFS" / "research_1to1"
    dst_res = REPO_DIR / "assets" / "gis" / "research_1to1"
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

    # 2. Đồng bộ Hero Landmarks GLB (chọn bản mtime cao nhất, fallback nếu lỗi, dọn mặt biển Z-fighting)
    src_lm_root = drive_root / "02_ASSETS_3D" / "landmarks"
    dst_lm_root = REPO_DIR / "assets" / "landmarks"
    dst_lm_root.mkdir(parents=True, exist_ok=True)
    draco_jobs: List[Tuple[Path, str]] = []
    ready_lm_versions: Dict[str, int] = {}
    lm_candidates = select_best_drive_glbs(src_lm_root, valid_lm_ids, max_mb=24.0)
    for cid, cands in sorted(lm_candidates.items()):
        best_top = cands[0]
        dst = dst_lm_root / f"{cid}.glb"
        prev_rec = source_map["landmarks"].get(cid, {})
        need_update = (
            args.force_landmarks
            or (not dst.exists())
            or prev_rec.get("source_name") != best_top["source_name"]
            or abs(float(prev_rec.get("mtime", 0.0)) - best_top["mtime"]) > 1.0
            or int(prev_rec.get("size", 0)) != best_top["size"]
        )
        if need_update:
            picked = None
            for cand in cands:
                tmp_dst = dst.with_suffix(".glb.sync.tmp")
                try:
                    shutil.copy2(cand["path"], tmp_dst)
                    verify_glb_basic(tmp_dst, max_mb=24.0)
                    sea_clean = clean_landmark_sea_zfighting(tmp_dst)
                    tmp_dst.replace(dst)
                    picked = cand
                    draco_jobs.append((dst, "landmark"))
                    real_ver = max(report_versions.get(cid, 0), int(cand["version"]))
                    source_map["landmarks"][cid] = {
                        "source_name": cand["source_name"],
                        "version": real_ver,
                        "mtime": cand["mtime"],
                        "size": cand["size"],
                    }
                    extra_sea = f" | sea_cleaned={sea_clean['removed_prims']} {sea_clean['removed_names']}" if sea_clean["removed_prims"] else ""
                    print(f"[SYNC_LM] {cid:36s} <- {cand['source_name']} (v{real_ver}, {cand['size']/1e6:.2f} MB){extra_sea}")
                    break
                except Exception as e:
                    if tmp_dst.exists():
                        tmp_dst.unlink()
                    print(f"[SKIP_BAD_LM] {cand['source_name']}: {e}")
            if picked is None:
                continue
        ready_lm_versions[cid] = max(
            report_versions.get(cid, 0),
            int(source_map["landmarks"].get(cid, {}).get("version", best_top["version"])),
        )
    removed_lm_dups = cleanup_duplicate_asset_files(dst_lm_root, valid_lm_ids)

    # 3. Đồng bộ Microblocks GLB & chạy DEM-Conformal Rebasing trước khi nén Draco
    src_mb_root = drive_root / "02_ASSETS_3D" / "microblocks"
    dst_mb_root = REPO_DIR / "assets" / "microblocks"
    dst_mb_root.mkdir(parents=True, exist_ok=True)
    ready_mb_versions: Dict[str, int] = {}
    rebased_count = 0
    mb_candidates = select_best_drive_glbs(src_mb_root, valid_mb_ids, max_mb=24.0)
    for cid, cands in sorted(mb_candidates.items()):
        dst = dst_mb_root / f"{cid}.glb"
        best_top = cands[0]
        prev_rec = source_map["microblocks"].get(cid, {})
        need_update = (
            args.force_microblocks
            or (not dst.exists())
            or prev_rec.get("source_name") != best_top["source_name"]
            or abs(float(prev_rec.get("mtime", 0.0)) - best_top["mtime"]) > 1.0
            or int(prev_rec.get("size", 0)) != best_top["size"]
        )
        if need_update:
            mb_meta = mb_by_id.get(cid, {})
            target_xz = (float(mb_meta["center_x"]), float(mb_meta["center_z"])) if ("center_x" in mb_meta and "center_z" in mb_meta) else None
            picked = None
            for cand in cands:
                tmp_dst = dst.with_suffix(".glb.sync.tmp")
                try:
                    shutil.copy2(cand["path"], tmp_dst)
                    verify_glb_basic(tmp_dst, max_mb=24.0)
                    rb_info = rebase_microblock_glb_to_real_dem(tmp_dst, real_dem_fn, target_center_xz=target_xz)
                    tmp_dst.replace(dst)
                    rebased_count += 1
                    picked = cand
                    real_ver = max(report_versions.get(cid, 0), int(cand["version"]))
                    shift_tag = f" | origin_shift={rb_info['origin_shift_m']}m" if rb_info.get("origin_shift_m") else ""
                    print(
                        f"[REBASE_MB] {cid:30s} <- {cand['source_name']} (v{real_ver}) | "
                        f"kept={rb_info['kept']} | removed={rb_info['removed']} {rb_info.get('removed_names', [])} | accs={rb_info.get('accessors_rebased', 0)}{shift_tag}"
                    )
                    draco_jobs.append((dst, "microblock"))
                    source_map["microblocks"][cid] = {
                        "source_name": cand["source_name"],
                        "version": real_ver,
                        "mtime": cand["mtime"],
                        "size": cand["size"],
                    }
                    break
                except Exception as e:
                    if tmp_dst.exists():
                        tmp_dst.unlink()
                    print(f"[SKIP_BAD_MB] {cand['source_name']}: {e}")
            if picked is None:
                continue
        ready_mb_versions[cid] = max(
            report_versions.get(cid, 0),
            int(source_map["microblocks"].get(cid, {}).get("version", best_top["version"])),
        )
    removed_mb_dups = cleanup_duplicate_asset_files(dst_mb_root, valid_mb_ids)

    if draco_jobs:
        compress_draco_batch(draco_jobs, force=True)

    source_map["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
    source_map_tmp = source_map_path.with_suffix(".json.tmp")
    source_map_tmp.write_text(json.dumps(source_map, ensure_ascii=False, indent=2), encoding="utf-8")
    source_map_tmp.replace(source_map_path)

    # 4. Cập nhật world-index.json (gắn cache-buster ?v=<sync_tag>, asset_version thật, geo fixes, yaw_deg) & TASK_BOARD.json
    sync_tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    for lm in wi.get("landmarks", []):
        lid = lm["id"]
        if lid in ready_lm_versions or (dst_lm_root / f"{lid}.glb").exists():
            lm["status"] = "ready"
            lm["glb_ready"] = True
            lm["glb_url"] = f"./assets/landmarks/{lid}.glb?v={sync_tag}"
            lm["asset_version"] = max(report_versions.get(lid, 0), ready_lm_versions.get(lid, int(lm.get("asset_version", 1))))
            lm["foundation_skirt_m"] = compute_landmark_skirt_m(lm, real_dem_fn)
        if lid in HAN_BRIDGE_YAW_DEG:
            lm["yaw_deg"] = HAN_BRIDGE_YAW_DEG[lid]
        elif lm.get("category") == "bridges":
            lm["yaw_deg"] = 0.0
    for mb in wi.get("microblocks", []):
        bid = mb["block_id"]
        if bid in ready_mb_versions or (dst_mb_root / f"{bid}.glb").exists():
            mb["status"] = "ready"
            mb["glb_ready"] = True
            mb["glb_url"] = f"./assets/microblocks/{bid}.glb?v={sync_tag}"
            mb["asset_version"] = max(report_versions.get(bid, 0), ready_mb_versions.get(bid, int(mb.get("asset_version", 1))))
    wi["stats"]["landmarks_ready"] = sum(1 for x in wi.get("landmarks", []) if x.get("glb_ready"))
    wi["stats"]["microblocks_ready"] = sum(1 for x in wi.get("microblocks", []) if x.get("glb_ready"))
    wi["generated_at_utc"] = datetime.now(timezone.utc).isoformat()
    wi_tmp = wi_path.with_suffix(".json.tmp")
    wi_tmp.write_text(json.dumps(wi, ensure_ascii=False, indent=2), encoding="utf-8")
    wi_tmp.replace(wi_path)

    if geo_fixes:
        print(f"[GEO_FIXES] {json.dumps(geo_fixes, ensure_ascii=False)}")

    # Đồng bộ trạng thái task từ Drive results/ lên cả Local và Drive
    sync_task_board_state(drive_root)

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

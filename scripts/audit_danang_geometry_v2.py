# -*- coding: utf-8 -*-
"""
Kiểm toán hình học, tọa độ, Z-fighting, VRAM texture và Draco phiên bản v16-v17
cho toàn bộ 24 ô địa hình, 36 landmarks và 22 microblocks Đà Nẵng.
Xuất báo cáo chi tiết ra state/DANANG_V17_GEOMETRY_AUDIT.json.
"""

from __future__ import annotations

import json
import math
import struct
import sys
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

REPO_DIR = Path(r"D:\MAA\DANANG_TERRAIN_3D\danang-3d-digital-twin")
sys.path.insert(0, str(REPO_DIR / "scripts"))

import sync_drive_to_github_danang as sd  # noqa: E402
import audit_glb_tiles as tile_audit  # noqa: E402

AUDIT_OUT = REPO_DIR / "state" / "DANANG_V17_GEOMETRY_AUDIT.json"


def _expected_role_max_dim(is_pure_data: bool, kind: str, img_count: int) -> int:
    if img_count >= 48 or kind == "microblock":
        return 256 if is_pure_data else 512
    if img_count >= 24:
        return 384 if is_pure_data else 768
    return 512 if is_pure_data else 1024


def _classify_image_roles_py(gltf: Dict[str, Any]) -> Dict[int, set]:
    roles: Dict[int, set] = {}
    textures = gltf.get("textures") or []

    def add_role(tex_info: Any, role: str) -> None:
        if not isinstance(tex_info, dict) or "index" not in tex_info:
            return
        t_idx = tex_info["index"]
        if not isinstance(t_idx, int) or t_idx >= len(textures):
            return
        src = textures[t_idx].get("source")
        if src is not None:
            roles.setdefault(int(src), set()).add(role)

    for m in gltf.get("materials") or []:
        pbr = m.get("pbrMetallicRoughness") or {}
        add_role(pbr.get("baseColorTexture"), "baseColor")
        add_role(pbr.get("metallicRoughnessTexture"), "metallicRoughness")
        add_role(m.get("normalTexture"), "normal")
        add_role(m.get("occlusionTexture"), "occlusion")
        add_role(m.get("emissiveTexture"), "emissive")
    return roles


def inspect_glb_v2(
    path: Path,
    kind: str,
    sea_keys: Tuple[str, ...],
) -> Dict[str, Any]:
    sz = path.stat().st_size
    gltf, bin_buf = sd.parse_glb_raw(path)
    meshes = gltf.get("meshes") or []
    mats = gltf.get("materials") or []
    accessors = gltf.get("accessors") or []
    images = gltf.get("images") or []
    bvs = gltf.get("bufferViews") or []

    has_draco = "KHR_draco_mesh_compression" in (gltf.get("extensionsUsed") or [])
    nan_inf = False
    terrain_meshes_present: List[str] = []
    sea_zfight_left: List[str] = []
    bad_draco_bvs: List[str] = []

    xs_min, ys_min, zs_min = 1e18, 1e18, 1e18
    xs_max, ys_max, zs_max = -1e18, -1e18, -1e18

    for m in meshes:
        mname_raw = m.get("name") or ""
        mname = mname_raw.upper()
        prims = m.get("primitives") or []
        if kind == "microblock" and "TERRAIN" in mname and len(prims) > 0:
            terrain_meshes_present.append(mname_raw)
        for pr_idx, pr in enumerate(prims):
            ext_draco = (pr.get("extensions") or {}).get("KHR_draco_mesh_compression")
            if isinstance(ext_draco, dict):
                dbv_idx = ext_draco.get("bufferView")
                if not isinstance(dbv_idx, int) or dbv_idx < 0 or dbv_idx >= len(bvs):
                    bad_draco_bvs.append(f"{mname_raw}[{pr_idx}]:invalid_bv={dbv_idx}")
                else:
                    dbv = bvs[dbv_idx]
                    doff = int(dbv.get("byteOffset", 0))
                    dlen = int(dbv.get("byteLength", 0))
                    if dlen < 8 or doff + dlen > len(bin_buf) or bin_buf[doff : doff + 5] != b"DRACO":
                        head_hex = bytes(bin_buf[doff : doff + 8]).hex()
                        bad_draco_bvs.append(f"{mname_raw}[{pr_idx}]:bv={dbv_idx},head={head_hex}")
            pi = (pr.get("attributes") or {}).get("POSITION")
            if pi is None or pi >= len(accessors):
                continue
            acc = accessors[pi]
            amin = acc.get("min")
            amax = acc.get("max")
            if amin and amax and len(amin) == 3 and len(amax) == 3:
                vals = amin + amax
                if not all(math.isfinite(float(v)) for v in vals):
                    nan_inf = True
                xs_min = min(xs_min, float(amin[0]))
                ys_min = min(ys_min, float(amin[1]))
                zs_min = min(zs_min, float(amin[2]))
                xs_max = max(xs_max, float(amax[0]))
                ys_max = max(ys_max, float(amax[1]))
                zs_max = max(zs_max, float(amax[2]))
                ymin_p, ymax_p = float(amin[1]), float(amax[1])
            else:
                ymin_p, ymax_p = 1e9, -1e9

            mat_idx = pr.get("material")
            mat_name_raw = ""
            if mat_idx is not None and 0 <= int(mat_idx) < len(mats):
                mat_name_raw = mats[int(mat_idx)].get("name") or ""
            mat_name = mat_name_raw.upper()
            if sd.is_sea_water_primitive(mname, mat_name, len(prims)) and ymax_p <= 0.65:
                sea_zfight_left.append(f"{mname_raw}/{mat_name_raw}".strip("/"))

    # Kiểm tra kích thước texture & số emissiveTexture
    img_roles = _classify_image_roles_py(gltf)
    img_count = len(images)
    oversize_imgs: List[Dict[str, Any]] = []
    max_img_dim = 0
    for idx, im in enumerate(images):
        bv_idx = im.get("bufferView")
        if bv_idx is None or bv_idx >= len(bvs):
            continue
        bv = bvs[bv_idx]
        off = int(bv.get("byteOffset", 0))
        blen = int(bv.get("byteLength", 0))
        raw_img = bytes(bin_buf[off : off + blen])
        try:
            with Image.open(BytesIO(raw_img)) as pim:
                w, h = pim.size
        except Exception:
            continue
        dim = max(w, h)
        max_img_dim = max(max_img_dim, dim)
        rset = img_roles.get(idx, set())
        is_pure_data = bool(rset & {"normal", "metallicRoughness", "occlusion"}) and not bool(rset & {"baseColor", "emissive"})
        allowed = _expected_role_max_dim(is_pure_data, kind, img_count)
        if dim > allowed:
            oversize_imgs.append({"img": idx, "size": [w, h], "allowed": allowed, "roles": sorted(rset)})

    emissive_tex_count = sum(1 for m in mats if isinstance(m.get("emissiveTexture"), dict))

    cx = 0.5 * (xs_min + xs_max) if xs_min < xs_max else 0.0
    cz = 0.5 * (zs_min + zs_max) if zs_min < zs_max else 0.0
    return {
        "size_mb": round(sz / 1e6, 3),
        "has_draco": has_draco,
        "nan_inf": nan_inf,
        "meshes": len(meshes),
        "materials": len(mats),
        "images": img_count,
        "emissive_textures": emissive_tex_count,
        "max_img_dim": max_img_dim,
        "oversize_imgs": oversize_imgs,
        "terrain_meshes_present": terrain_meshes_present,
        "sea_zfight_left": sea_zfight_left,
        "bad_draco_bvs": bad_draco_bvs,
        "bbox_center_xz": [round(cx, 2), round(cz, 2)],
        "bbox_y": [round(ys_min, 2), round(ys_max, 2)] if ys_min < ys_max else [0.0, 0.0],
    }


def dir_size_mb(path: Path) -> float:
    total = 0
    if path.exists():
        for p in path.rglob("*"):
            if p.is_file():
                total += p.stat().st_size
    return round(total / 1e6, 2)


def main() -> None:
    wi = json.loads((REPO_DIR / "api" / "world-index.json").read_text(encoding="utf-8"))
    real_dem_fn = sd.build_real_dem_sampler(REPO_DIR)

    # 1. Kiểm toán 24 Tiles + Sea Surface (tái sử dụng audit_glb_tiles)
    tile_audit.main()
    tiles_rep = json.loads((REPO_DIR / "state" / "GLB_EXPORT_AUDIT.json").read_text(encoding="utf-8"))

    # 2. Kiểm toán 36 Landmarks
    lm_reports: List[Dict[str, Any]] = []
    lm_failures: List[str] = []
    mb_tp_west = next((x for x in wi["microblocks"] if x["block_id"] == "MB_DN_THUAN_PHUOC_WEST"), None)
    tp_x_max = float((mb_tp_west or {}).get("bounds", {}).get("x_max", 7077.47))

    for lm in wi.get("landmarks", []):
        lid = lm["id"]
        gp = REPO_DIR / "assets" / "landmarks" / f"{lid}.glb"
        if not gp.exists():
            lm_failures.append(f"{lid}: thiếu file GLB")
            continue
        info = inspect_glb_v2(gp, "landmark", sd.LANDMARK_SEA_PRIMITIVE_KEYS)
        dem_here = float(real_dem_fn(float(lm["x"]), float(lm["z"])))
        errs = []
        if info["size_mb"] >= 24.0:
            errs.append(f"quá lớn {info['size_mb']}MB")
        if info["nan_inf"]:
            errs.append("NaN/Inf")
        if info["sea_zfight_left"]:
            errs.append(f"còn mặt biển giả {info['sea_zfight_left']}")
        if info["bad_draco_bvs"]:
            errs.append(f"lỗi Draco bufferView: {info['bad_draco_bvs'][:3]}")
        if info["oversize_imgs"]:
            errs.append(f"ảnh vượt chuẩn VRAM: {info['oversize_imgs']}")
        if int(lm.get("asset_version", 1)) < 16:
            errs.append(f"asset_version cũ v{lm.get('asset_version')}")
        if lid == "cang_lien_chieu" and (dem_here > 0.5 or lm.get("foundation_skirt_m", 1) != 0.0):
            errs.append(f"cang_lien_chieu DEM={dem_here:.2f}, skirt={lm.get('foundation_skirt_m')}")
        if lid == "cang_tien_sa_hai_dang_son_tra":
            if dem_here > 1.5 or float(lm["x"]) <= tp_x_max or lm.get("foundation_skirt_m", 1) != 0.0:
                errs.append(f"cang_tien_sa DEM={dem_here:.2f}, x={lm['x']}, skirt={lm.get('foundation_skirt_m')}")
        if lid == "intercontinental_son_tra" and (not (0.5 <= dem_here <= 10.0) or lm.get("foundation_skirt_m", 1) != 0.0):
            errs.append(f"intercontinental DEM={dem_here:.2f}, skirt={lm.get('foundation_skirt_m')}")
        if lid == "chua_quan_the_am_hoa_hai" and (not (1.0 <= dem_here <= 6.0) or lm.get("foundation_skirt_m", 1) != 0.0):
            errs.append(f"chua_quan_the_am DEM={dem_here:.2f}, skirt={lm.get('foundation_skirt_m')}")
        if lid in sd.HAN_BRIDGE_YAW_DEG and "yaw_deg" not in lm:
            errs.append("thiếu yaw_deg")
        if errs:
            lm_failures.append(f"{lid}: {', '.join(errs)}")
        lm_reports.append({
            "id": lid,
            "version": lm.get("asset_version"),
            "ground_y": lm.get("ground_y"),
            "dem_y": round(dem_here, 2),
            "skirt_m": lm.get("foundation_skirt_m"),
            "yaw_deg": lm.get("yaw_deg", 0.0),
            **info,
            "errors": errs,
        })

    # 3. Kiểm toán 22 Microblocks
    mb_reports: List[Dict[str, Any]] = []
    mb_failures: List[str] = []
    for mb in wi.get("microblocks", []):
        bid = mb["block_id"]
        gp = REPO_DIR / "assets" / "microblocks" / f"{bid}.glb"
        if not gp.exists():
            mb_failures.append(f"{bid}: thiếu file GLB")
            continue
        info = inspect_glb_v2(gp, "microblock", sd.SEA_WATER_PRIMITIVE_KEYS)
        cx, cz = info["bbox_center_xz"]
        tx, tz = float(mb["center_x"]), float(mb["center_z"])
        offset_m = round(math.hypot(cx - tx, cz - tz), 2)
        errs = []
        if info["size_mb"] >= 24.0:
            errs.append(f"quá lớn {info['size_mb']}MB")
        if info["nan_inf"]:
            errs.append("NaN/Inf")
        if info["terrain_meshes_present"]:
            errs.append(f"còn TERRAIN_MB: {info['terrain_meshes_present']}")
        if info["sea_zfight_left"]:
            errs.append(f"còn mặt biển giả: {info['sea_zfight_left']}")
        if info["bad_draco_bvs"]:
            errs.append(f"lỗi Draco bufferView: {info['bad_draco_bvs'][:3]}")
        if info["oversize_imgs"]:
            errs.append(f"ảnh vượt chuẩn VRAM: {info['oversize_imgs']}")
        if int(mb.get("asset_version", 1)) < 16:
            errs.append(f"asset_version cũ v{mb.get('asset_version')}")
        max_allow_offset = 80.0 if bid in ("MB_DN_AN_THUONG_PHOBIEN", "MB_DN_THUAN_PHUOC_WEST") else 180.0
        if offset_m > max_allow_offset:
            errs.append(f"lệch tâm {offset_m}m > {max_allow_offset}m")
        if errs:
            mb_failures.append(f"{bid}: {', '.join(errs)}")
        mb_reports.append({
            "block_id": bid,
            "version": mb.get("asset_version"),
            "target_xz": [round(tx, 2), round(tz, 2)],
            "offset_m": offset_m,
            **info,
            "errors": errs,
        })

    assets_sizes = {
        "tiles_mb": dir_size_mb(REPO_DIR / "assets" / "tiles"),
        "landmarks_mb": dir_size_mb(REPO_DIR / "assets" / "landmarks"),
        "microblocks_mb": dir_size_mb(REPO_DIR / "assets" / "microblocks"),
        "gis_mb": dir_size_mb(REPO_DIR / "assets" / "gis"),
        "total_assets_mb": dir_size_mb(REPO_DIR / "assets"),
    }

    passed = (
        bool(tiles_rep.get("passed"))
        and len(lm_reports) == 36
        and len(mb_reports) == 22
        and len(lm_failures) == 0
        and len(mb_failures) == 0
    )

    audit_summary = {
        "passed": passed,
        "audited_at_utc": datetime.now(timezone.utc).isoformat(),
        "tiles_summary": {
            "passed": tiles_rep.get("passed"),
            "terrain_tiles_verified": tiles_rep.get("terrain_tiles_verified"),
            "checked_seam_pairs": tiles_rep.get("checked_seam_pairs"),
            "max_seam_error_m": tiles_rep.get("max_seam_error_m"),
            "has_sea_surface": tiles_rep.get("has_sea_surface"),
        },
        "landmarks_verified": len(lm_reports),
        "landmarks_failures": lm_failures,
        "microblocks_verified": len(mb_reports),
        "microblocks_failures": mb_failures,
        "assets_sizes_mb": assets_sizes,
        "landmarks": lm_reports,
        "microblocks": mb_reports,
    }

    AUDIT_OUT.parent.mkdir(parents=True, exist_ok=True)
    AUDIT_OUT.write_text(json.dumps(audit_summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "passed": passed,
        "tiles_passed": tiles_rep.get("passed"),
        "landmarks_verified": len(lm_reports),
        "landmarks_failures": lm_failures,
        "microblocks_verified": len(mb_reports),
        "microblocks_failures": mb_failures,
        "assets_sizes_mb": assets_sizes,
    }, ensure_ascii=False, indent=2))

    if not passed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

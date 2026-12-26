# TP. Đà Nẵng 3D Digital Twin (2.400 km²)

Bản sao số 3D toàn bộ thành phố **Đà Nẵng** (`60 × 40 km`), bao gồm **Bán đảo Sơn Trà**, **Bà Nà Hills – Đỉnh Núi Chúa**, **Đèo Hải Vân**, **Ngũ Hành Sơn**, **Sông Hàn**, **Vịnh Đà Nẵng** và vùng đồng bằng – đồi núi **Hòa Vang**.

- **Web 3D Viewer (GitHub Pages):** https://phietgemini-rgb.github.io/danang-3d-digital-twin/
- **Kho lưu trữ nguồn:** https://github.com/phietgemini-rgb/danang-3d-digital-twin

![Tổng quan 8 góc nhìn Đà Nẵng 3D](./assets/previews/DANANG_TERRAIN_CONTACT_SHEET_8VIEWS.jpg)

## Thông Số Dữ Liệu Nền Tảng (Giai Đoạn 1 — BlendMax GIS 3D v4.1)

| Hạng mục | Giá trị thực tế đã kiểm toán |
| :--- | :--- |
| **Phạm vi & Lưới chuẩn** | `60 × 40 km` (`2.400 km²`), `24` ô `10 × 10 km` (`gx ∈ [-3..2], gy ∈ [-2..1]`), khớp biên **`0.000 m`** trên `38/38` cạnh |
| **Điểm neo tọa độ (Master Anchor)** | Vịnh Đà Nẵng `16.1050°N, 108.1500°E` (glTF Y-Up: `+X` Đông, `+Y` Cao độ MSL, `+Z` Nam) |
| **Biên độ cao độ DEM** | `-0.30 m` (đáy biển dưới mặt nước `+0.05 m`) đến **`+1.595,72 m`** (Bà Nà `~1.444 m`, Đèo Hải Vân `~476 m`, Sơn Trà `~470 m`) |
| **Công trình đô thị** | **`273.255` công trình** (`165` cao tầng `>= 21 m` với 4 hệ Facade `1024px` + `273.090` nhà thấp tầng đa sắc mái Solid) |
| **Thảm thực vật** | **`95.188` gốc cây 3D** (`assets/tiles/*_trees.bin`, hiển thị `InstancedMesh`, `0` cây trên biển) |
| **Dung lượng web tối ưu** | `30` tệp GLB nén Draco (`141.15 MB` tổng, `100%` tệp `< 22 MB`, không nén mép lưới `TERRAIN`) |

## Kiến Trúc Tinh Chỉnh 1:1 Đa Tác Tử (Gemini Web + Drive + GitHub)

Dự án sử dụng bảng điều phối [`state/TASK_BOARD.json`](./state/TASK_BOARD.json) với **28 nhiệm vụ không chồng lấn** chia làm 3 làn để các tác tử Gemini Web liên tục thu thập tư liệu thực địa và nâng cấp từng công trình biểu tượng lên chi tiết `1:1`:

1. **`DATA_RESEARCH_1TO1` (4 nhóm):** Thu thập thông số kích thước mét thực, kiến trúc, ảnh đối chiếu và vật liệu cho 16 địa danh Đà Nẵng.
2. **`LANDMARK_3D_HERO` (16 công trình):** Dựng mô hình GLB PBR chi tiết `20k–95k tris` (`<= 15 MB`) cho Cầu Rồng, Cầu Trần Thị Lý, Cầu Sông Hàn, Cầu Thuận Phước, Cầu Vàng, Làng Pháp Bà Nà, Chùa Linh Ứng Sơn Trà, Hải Vân Quan, TTHC Trái Bắp, Wyndham Soleil, Novotel, Sun Wheel, Ngũ Hành Sơn, Sân bay Đà Nẵng, Bảo tàng Chăm – Nhà thờ Con Gà, Cảng Tiên Sa.
3. **`TILE_LOD3_MICROBLOCK` (8 tiểu khu `1×1 km`):** Nâng cấp chi tiết đô thị và địa hình trọng điểm (Bạch Đằng, Hải Châu CBD, Mỹ Khê, Sơn Trà, Đỉnh Bà Nà, Đèo Hải Vân, Ngũ Hành Sơn, Nguyễn Tất Thành).

## Cấu Trúc Thư Mục Chính

- `index.html`, `css/`, `js/` — Trình xem 3D WebGL (Three.js r128, điều khiển kiểu SketchUp, đo khoảng cách 3D, ánh sáng 4 khung giờ, Minimap `6×4`).
- `api/world-index.json` — Chỉ mục toàn cục cho Web 3D Viewer và các công cụ tự động.
- `state/contracts/` — Hợp đồng tọa độ `GRID_CONTRACT.json`, danh mục 16 địa danh `LANDMARKS_MASTER_REGISTRY.json`, chuẩn PBR `LOD3_PBR_HERO_CONTRACT.json`.
- `assets/tiles/` — 24 ô GLB địa hình + công trình, mặt biển thống nhất và 22 tệp cây `*_trees.bin`.
- `assets/gis/`, `assets/pbr/` — Ảnh vệ tinh `1024px`, gói tóm tắt GIS 8 ô trọng điểm và 16 bản đồ Facade `1024px`.
- `scripts/` — Bộ script xuất Blender (`export_danang_blend_to_web_glb.py`), nén Draco (`draco_compress_worker.mjs` đã vá `TEX_COORD`), kiểm định biên `0.000 m`, đồng bộ Drive → GitHub và khởi chạy tác tử Gemini Web.

## Nâng Cấp Đồ Họa & Kiểm Toán `v38` (`?v=20261226a`)

- **Bầu trời quang học & Mây thể tích FBM:** Port công nghệ bầu trời Rayleigh/Mie + mây thể tích 4-octave Domain-Warped FBM tự đổ bóng + hòa sương chân trời mượt (từ Engine PBR Studio v3.20+) vào `js/danang_graphics.js` và `js/pbr_studio_engine.js`.
- **Biển Vịnh Đà Nẵng – Mỹ Khê – Sông Hàn:** Thay sóng `sin/cos` lặp bằng sóng FBM phi tuần hoàn (0% vằn sọc, 0% Moiré); dải chuyển màu nước nông ngọc bích ven Mỹ Khê / Bãi Bụt / Sơn Trà sang xanh lam thẫm ngoài khơi; phản xạ ánh đèn LED đổi màu tinh tế của **Cầu Rồng – Cầu Sông Hàn – Cầu Trần Thị Lý – Cầu Thuận Phước** ban đêm.
- **Sương mây núi nhẹ & Đêm điện ảnh:** Thêm lớp sương mây mỏng quanh sườn **Bà Nà Hills – Cầu Vàng – Đèo Hải Vân – Đỉnh Bàn Cờ**; cân bằng lại phơi sáng/ambient ban đêm và cường độ đèn `emissiveMap`.
- **Chuẩn hóa Draco & Kiểm toán hình học:** Vá bug `encoderModule.TEXCOORD_0` → `encoderModule.TEX_COORD` trong `scripts/draco_compress_worker.mjs`; kiểm toán đạt `passed: true` (`24/24` ô địa hình raw float32 khóa biên `0.000 m`, `36/36` landmarks & `22/22` microblocks nén Draco, `0` NaN/Inf, `0` mặt biển giả Z-fighting).
- **Tinh chỉnh HUD & Nhãn:** Sửa lỗi rút gọn nhãn `Cáp Treo Bà Nà` và tách gọn `#hud-bottom` khỏi `#quick-dock` trên Desktop `1440×900`/`1920×1080` lẫn Mobile `390×844`/`375×812`.

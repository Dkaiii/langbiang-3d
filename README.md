# Langbiang 3D

Bản đồ tương tác vùng núi Langbiang, Đà Lạt. Bản dựng có sẵn lưới cao độ, ảnh vệ tinh, lớp phủ, đường mòn, sáu điểm đến và phông chữ tiếng Việt. Trình duyệt đọc tài nguyên cùng máy chủ. Sau khi cài các thư viện, bạn có thể xem bản đồ mà không cần kết nối Internet.

## Chạy trên Windows

Mở PowerShell tại thư mục dự án. Dùng một trong các lệnh sau.

| Việc cần làm | Lệnh |
| --- | --- |
| Mở bản đồ trong trình duyệt | `.\langbiang.cmd` |
| Chạy chế độ phát triển, tự cài thư viện nếu thiếu | `.\langbiang.cmd dev` |
| Tạo bản phát hành trong `dist/` | `.\langbiang.cmd build` |
| Xem bản đã biên dịch | `.\langbiang.cmd preview` |
| Chạy kiểm tra chức năng | `.\langbiang.cmd test` |
| Dựng lại 6 ảnh và clip | `.\langbiang.cmd qa` |

**Xem từ bản ZIP.** Giải nén toàn bộ thư mục, sau đó bấm đúp `langbiang.cmd`. Khi đã có `dist/` và chưa cài thư viện, máy chỉ cần Node.js để mở bản dựng ngoại tuyến. Lệnh `.\langbiang.cmd preview` cũng dùng được khi không có npm. Giữ cửa sổ lệnh mở trong lúc xem và nhấn Ctrl+C để dừng. Nếu cổng 4173 đang bận, hãy dùng địa chỉ HTTP in trong cửa sổ lệnh. Trình duyệt chặn việc nạp mô-đun và dữ liệu khi mở trực tiếp `dist/index.html` qua giao thức `file:`.

**Chỉnh sửa mã nguồn.** Dùng Chromium có WebGL 2 và Node.js 24 kèm npm. Tệp lệnh nhận được môi trường Node của Codex trên máy hiện tại. Nếu đã cài thư viện, `.\langbiang.cmd` mở máy chủ phát triển Vite. Máy có npm tiêu chuẩn có thể chạy `npm ci` lần đầu, sau đó dùng `npm run dev`, `npm run build` hoặc `npm run preview`.

Nếu đã giải nén bản bàn giao và chỉ muốn xem, máy có Python 3 có thể chạy `python -m http.server 4173 --bind 127.0.0.1 --directory dist` rồi mở [bản cục bộ](http://127.0.0.1:4173/). Cách này không cần tải lại thư viện Node.

## Triển khai lên GitHub Pages

Trong **Settings → Pages → Build and deployment → Source**, chọn **GitHub Actions**. Mỗi lần đẩy mã lên `main`, [quy trình triển khai](.github/workflows/deploy.yml) dùng Node.js 24, chạy `npm ci` và `npm run build` rồi xuất bản thư mục `dist/`. Nếu đã đẩy mã trước khi bật Pages, vào **Actions → Deploy Langbiang 3D to GitHub Pages → Run workflow**, chọn `main` và chạy lại.

Dữ liệu trong `public/data/` được lưu cùng mã nguồn. Vite dùng đường dẫn tương đối để bản đồ tải được dữ liệu khi trang nằm trong thư mục con của tên miền.

## Khám phá

- Kéo chuột trái để xoay, kéo chuột phải để dịch, cuộn để thu phóng. Trên màn hình cảm ứng, dùng một hoặc hai ngón. Bấm la bàn để nhìn về hướng bắc. Nút tâm ngắm đưa máy quay về toàn cảnh.
- Bấm một nhãn hoặc mở **Thông tin và địa điểm** để đến đỉnh núi, cổng, trạm hay hồ. Chọn đồng hồ để đổi giờ, mật độ mây, độ cao trần mây và mưa phùn. **Cài đặt bản đồ** cho phép thay đổi nhãn, số cây và tỉ lệ cao độ.
- Trong thẻ dưới màn hình, bấm **Tuyến đường** để chọn tuyến hoặc tải GPX. Bấm **Độ cao** để mở biểu đồ. Rê chuột, chạm, kéo thanh tua hoặc bấm trên đường trong cảnh để đổi vị trí. Khi đang phát, bấm vào biểu đồ để dừng và chọn lại vị trí.
- Chọn **Tự do**, **Bám sát** hoặc **Bay điện ảnh**. Ở 1×, dấu chỉ đường di chuyển 58 m mỗi giây. Ước tính Naismith dùng cự ly đi bộ chia cho 5 km/giờ, cộng một giờ cho mỗi 600 m leo lên. Con số này chưa tính nghỉ, thời tiết hay thời gian ngồi xe.
- GPX tải từ trình duyệt chỉ nằm trong bộ nhớ của thẻ đang mở. Trình đọc giữ cao độ và mốc giờ gốc khi có, tính cự ly Haversine và dùng cao độ DEM để khớp biểu đồ với núi. Tệp phải nằm trong khung, dài từ 1 m, tối đa 12 MiB và 100.000 điểm. Nếu hai chặng có cùng điểm nối, bản đồ chỉ tính một lần. Khoảng trống giữa các chặng được nối thẳng và ghi là nội suy.
- Đặt con trỏ vào thanh tua hoặc biểu đồ rồi nhấn Home để về đầu, End để đến cuối. Phím mũi tên di chuyển từng mét trên thanh tua hoặc 1% chiều dài trên biểu đồ. Với tuyến ngắn hơn 10 m, mỗi bước trên thanh tua là 0,1 m.

## Nguồn và giới hạn

Dữ liệu tải ngày 26/12/2026. Khung chính trải từ 11,987° đến 12,107°B và từ 108,380° đến 108,500°Đ. Gốc WGS84 đặt tại 12,0472°B, 108,4400°Đ. Mỗi đơn vị cảnh bằng một mét. X tăng về đông, Z tăng về nam, Y tăng lên trên. Y bằng cao độ trừ 1.356,545654 m rồi nhân hệ số hiển thị từ 1 đến 1,8. Độ dốc, cự ly và biểu đồ luôn tính ở tỉ lệ thật.

- Ô Terrarium z14 trên AWS được giải mã thành 1.025 × 1.025 mẫu Float32 little-endian. Hàng đầu ở bắc, cột đầu ở tây, hai biên đều lấy mẫu. Khoảng cách nút xấp xỉ 12,76 × 12,96 m. Kích thước lưới xuất không thể hiện độ chính xác đo đạc. Vùng xa ngoài khung dùng các vòng lưới thưa lấy từ Terrarium và ảnh EOX z11.
- Ảnh Sentinel-2 cloudless 2025 có 2.049 × 2.049 điểm. Lớp phủ ESA WorldCover v200 năm 2021 ghép hai ô N09E108 và N12E108. Bờ nước kết hợp lớp nước và đa giác OpenStreetMap. Mực hồ mô phỏng là 1.419,32 m. Chỉ nền dưới nước khi hiển thị được hiệu chỉnh.
- Chưa có GPX thực địa kèm yêu cầu. Các tuyến dựng từ OpenStreetMap. Đường lên Đồi Radar dài 4,942 km một chiều, có 35,56 m nối nội suy. Núi Bà dài 9,245 km khứ hồi, có 33,04 m nối nội suy. Tuyến xe Jeep kết hợp đi bộ dài 5,392 km, trong đó 3,078 km đi xe và 8,97 m nội suy. Xem `segments` và `gaps` trong [trails.geojson](public/data/trails.geojson) để phân biệt từng đoạn.
- Cao độ đo từ DEM khác biển mốc. Vị trí trạm kiểm soát ước tính theo ngã rẽ. Hình dáng công trình, vị trí cây riêng lẻ và đường đi của mặt trời là mô phỏng. Dữ liệu không cập nhật theo thời gian thực. Hãy kiểm tra đường đi và quyền tiếp cận với ban quản lý trước chuyến đi.
- Xem [ghi công và điều kiện sử dụng](public/data/ATTRIBUTION.md). Ảnh EOxCloudless 2025 áp dụng [điều kiện phi thương mại của EOX](https://cloudless.eox.at/license-non-commercial). Khi dùng thương mại cần kiểm tra [giấy phép phù hợp](https://cloudless.eox.at/pricing). Các liên kết trong phần thông tin chỉ mở khi người xem bấm vào.

## Mã nguồn

| Thư mục | Vai trò |
| --- | --- |
| `data_pipeline/` | Tải ô dữ liệu, lưu đệm, ghép, xuất và xác minh. |
| `public/data/` | Gói GIS dùng ngay, gồm [metadata.json](public/data/metadata.json), [pois.json](public/data/pois.json) và ghi công. |
| `src/data/` và `src/workers/` | Kiểu dữ liệu, tải tài nguyên, giải mã DEM, tính vị trí cây và khoảng cách tới đường. |
| `src/scene/terrain/` | Lấy mẫu song tuyến tính, lưới 8 × 8 khối, bốn mức chi tiết, vật liệu địa hình và nước. |
| `src/scene/foliage/` và `landmarks/` | Các loài cây dùng chung hình học và vật liệu, mô hình điểm đến. |
| `src/scene/trails/` và `atmosphere/` | GPX, đường, phát hành trình, bầu trời, mây và ánh sáng. |
| `src/ui/` | Nhãn, thông tin, biểu đồ và điều khiển tiếng Việt. |
| `scripts/` | Kiểm tra tự động. Chạy `npm run qa` để tạo ảnh, clip `flythrough.webm` và số đo `report.json` trong thư mục cục bộ `qa_artifacts/`. |

## Dựng lại dữ liệu

Bước này chỉ cần khi muốn tải lại dữ liệu hoặc đưa GPX vào bản phát hành. Môi trường đã thử dùng Python 3.12. Trên Windows, nếu đã có `.venv`, chạy hai lệnh cuối.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r data_pipeline/requirements.txt
.\.venv\Scripts\python.exe data_pipeline/build_data.py
.\.venv\Scripts\python.exe data_pipeline/verify_data.py
```

Để ưu tiên bản ghi riêng, đặt `nuiba.gpx`, `radar.gpx` hoặc `jeep.gpx` trong `data_pipeline/input_gpx/`. Dữ liệu GPX đưa vào bằng cách này sẽ được ghi vào tệp GeoJSON công khai của bản dựng. Hãy kiểm tra quyền sử dụng trước khi phát hành. Nếu chỉ muốn xem tuyến của cá nhân, dùng nút tải tệp trong trình duyệt.

Riêng khi dựng lại tuyến Núi Bà từ `nuiba.gpx`, nếu hai đầu cách nhau hơn 300 m, chương trình mô phỏng lượt về theo đường lên. Trường `simulatedReturnFromM` ghi cự ly bắt đầu lượt về. Các đoạn đi ngược có nguồn `retraced`, còn đoạn nối qua chỗ thiếu dữ liệu vẫn ghi `interpolated`. Khi tải GPX trực tiếp trong trình duyệt, bản đồ chỉ hiện hành trình trong tệp.

Mỗi nguồn có bộ nhớ đệm ở `data_pipeline/cache/` kèm ngày tải và mã băm. Chương trình thử lại với thời gian chờ tăng dần. Khi thiếu ô DEM z14, chương trình đánh dấu NaN, lấy mẫu lại từ ô cha z13, chỉ nội suy các lỗ nhỏ từ điểm hợp lệ và dừng nếu vẫn thiếu. Ảnh EOX chuyển cả bộ sang năm 2024 nếu bộ năm 2025 không đủ. Gói mới được kiểm chứng trong thư mục tạm trước khi thay từng tệp đích. Sau đó chạy `npm run build` để cập nhật `dist/`.

## Kiểm tra và gỡ lỗi

- `python -m unittest discover -s data_pipeline -v` chạy các phép thử nguồn, HTTP, DEM và GPX. Phép thử dùng ô cha thật cần bộ đệm z13. Có thể tải thêm bằng `cd data_pipeline` rồi chạy `python -c "from sources import load_tiles; load_tiles(zoom=13)"`.
- `npx tsc --noEmit` và `npm test` kiểm tra TypeScript, bản dựng, lưới, gốc cây, giao diện, thời tiết, bộ nhớ GPU và khoảng cách camera. Dùng `npm run format:check` để kiểm tra định dạng.
- `node scripts/check_regressions.mjs` chạy riêng các phép thử trên bản dựng hiện có. Bộ thử kiểm tra tua và phát lại, xoay màn hình, chọn lại GPX, điểm quay đầu, tám kích thước màn hình, tệp dữ liệu bị hỏng và khôi phục WebGL khi trình duyệt hỗ trợ.
- Nếu có thông báo tệp bị hỏng hoặc sai phiên bản, hãy giải nén lại trọn bộ dữ liệu trước khi bấm **Thử lại**. Khi chạy qua localhost hoặc HTTPS, trang đối chiếu mã SHA-256 của các tệp với `metadata.json` trước khi dựng hình.
- `node scripts/visual_qa.mjs` tự biên dịch, phục vụ `dist/` ở máy cục bộ, đo tốc độ trên cùng khung nhìn và ghi đè bộ ảnh cùng clip trong `qa_artifacts/`. Cần Chromium, Chrome hoặc Edge. Nếu máy chưa có, chạy `npx playwright install chromium`. Có thể chỉ định tệp thực thi qua `CHROMIUM_PATH`. Trình mã hóa dùng FFmpeg từ `FFMPEG_PATH`, PATH hoặc `imageio-ffmpeg` trong môi trường Python.
- Trình kiểm tra thử ANGLE với tăng tốc GPU trước khi chuyển sang SwiftShader. Để bắt buộc chạy bằng phần mềm, đặt biến `LANGBIANG_GPU=swiftshader`. Đừng dùng kết quả chạy phần mềm để suy ra tốc độ GPU.
- Số lượt vẽ và tam giác lấy từ `renderer.info.render` cho toàn bộ khung trước, gồm bóng và hậu kỳ khi bật. FPS đo trong khoảng 2,4 giây sau khi ổn định ở 1.280 × 720, tỉ lệ điểm ảnh 1. Góc nhìn, độ phân giải, trình duyệt và phần cứng khác sẽ cho số đo khác.

Trong bảng điều khiển của trình duyệt, dùng `window.__LANGBIANG_DEBUG__` sau khi hiện bản đồ.

```js
const d = window.__LANGBIANG_DEBUG__
d.setTimeOfDay(5.5)
d.setCloudDensity(0.84)
d.setQuality('high')
d.setVerticalExaggeration(1)
d.selectRoute('nuiba')
d.setPlaybackProgress(0.45)
d.focusPoi('radar')
d.getPeakWorldPos('Núi Bà')
d.setCamera([-5250, 2050, 6950], [-2930, 345, 900])
d.getStats()
```

Các mã địa điểm là `nuiba`, `nuiong`, `radar`, `gate`, `station`, `lake`. Các mã tuyến là `nuiba`, `radar`, `jeep` và `gpx` sau khi tải tệp. `setClean(true)` ẩn giao diện và đường đi để chụp cảnh. `setClean(false)` hiện lại. `setSceneTime(null)` trả đồng hồ hoạt ảnh về thời gian thực sau khi ghi hình.

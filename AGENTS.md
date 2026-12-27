# Langbiang 3D

- Giữ gốc WGS84 tại 12.0472°B, 108.4400°Đ. Khung cố định 11.987–12.107°B, 108.380–108.500°Đ. Trong cảnh ENU, một đơn vị bằng một mét, +X đông, +Z nam, +Y lên. Y = (cao độ − minElev) × hệ số. Mặc định 1, giới hạn 1–1,8. Đo cự ly và độ dốc trên dữ liệu gốc.
- Mọi lưới chung biên, hàng 0 ở bắc, cột 0 ở tây. UV dữ liệu tăng về nam, flipY = false. Không căn theo tâm giả định của khung. Tọa độ gốc lệch tâm 0,0002°.
- Không tạo địa hình bằng nhiễu, điền 0, nâng đỉnh hay bịa số đo. Giữ nguồn, thời điểm, khoảng trống và cảnh báo khi phải dùng dữ liệu thay thế. Dừng nếu thiếu dữ liệu thật. Ghi rõ phần tuyến nội suy.
- Tách tải và kiểm định GIS trong data_pipeline, bộ lấy mẫu thuần và worker khỏi lớp dựng hình. Mọi tài nguyên khi chạy đặt cục bộ. Chữ trên giao diện dùng tiếng Việt có dấu.
- Mục tiêu 60 FPS máy tính, cắt theo vùng nhìn, ghép lưới và dùng instancing. Giới hạn 8.000/20.000/45.000 cây, tránh tạo đối tượng và đọc ngược GPU mỗi khung hình. Giải phóng bộ nhớ GPU và dừng worker khi tháo cảnh.
- Chạy cổng kiểm tra sau mỗi giai đoạn. Kiểm tra dữ liệu bằng `python data_pipeline/verify_data.py`, sau đó `npx tsc --noEmit`, `npm run build` và `node scripts/visual_qa.mjs`. Kiểm tra 6 góc máy, clip, lỗi WebGL/HTTP, nhãn, đồ thị, nhập GPX, số liệu renderer. Xem kỹ khe lưới, vách đá, bờ hồ, chân cây, lối đi, mây sát sườn, vùng tối và chữ trên màn hình hẹp. Không báo FPS mục tiêu thành kết quả đo.

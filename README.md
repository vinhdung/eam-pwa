# Quản lý thiết bị sản xuất (PWA offline cho iPhone)

App web cài lên màn hình chính iPhone và chạy **offline hoàn toàn**. Dữ liệu chỉ lưu trong iPhone (IndexedDB), không gửi đi đâu, không có máy chủ.

## Tính năng

| Module | Nội dung |
|---|---|
| Hồ sơ thiết bị | Phân cấp 4 tầng Xưởng → Dây chuyền → Thiết bị → Cụm; thông số, ảnh, tài liệu PDF; trạng thái; giờ chạy |
| Cấp chất lượng | 5 cấp (mặc định theo phân cấp VKTBKT, đổi tên/mô tả/màu trong Cài đặt); lịch sử chuyển cấp có lý do và số biên bản |
| Phụ kiện kèm theo | Đồng bộ bàn giao: SL biên bản / SL thực có, tình trạng, nơi cất; kiểm kê nhanh; cảnh báo thiếu |
| BOM | Vật tư, phụ tùng thay thế của từng thiết bị, liên kết kho, dùng cho dự trù mua |
| Bảo trì định kỳ (PM) | Theo lịch, theo giờ chạy, hoặc cái nào đến trước; checklist Đạt/Không đạt; tự trừ phụ tùng; mục không đạt → tạo phiếu sửa chữa |
| Sửa chữa, sự cố | Báo hỏng → Đang sửa → Chờ phụ tùng → Hoàn thành; ưu tiên; loại hỏng; giờ dừng máy; ảnh trước/sau; 5 Why, nguyên nhân gốc, biện pháp phòng ngừa; đánh dấu sự cố an toàn |
| Kho phụ tùng | Tồn kho, nhập/xuất/kiểm kê, mức tối thiểu, phụ tùng chiến lược, thời gian mua, gợi ý dự trù 90 ngày theo kế hoạch PM |
| KPI | MTBF, MTTR, Availability, tuân thủ PM, chi phí bảo trì, Pareto loại hỏng, top thiết bị dừng máy; lọc theo xưởng/dây chuyền |
| OEE | Cho dây chuyền được chọn; nhập theo ca hoặc import CSV/Excel (xuất từ SCADA) |
| ATLĐ | Thiết bị nghiêm ngặt: nhóm, số đăng ký, hồ sơ kiểm định, cảnh báo 30/15/7 ngày, nhãn CẤM VẬN HÀNH khi quá hạn/không đạt; người vận hành và hạn chứng chỉ; xuất sổ theo dõi |
| QR | Tem `TB:<mã>`; in hàng loạt A4 (AirPrint/PDF); quét bằng camera trong app |
| Dữ liệu | Sao lưu/khôi phục JSON; tệp Excel mẫu; nhập thiết bị, phụ tùng, phụ kiện, BOM, OEE; xuất báo cáo 10 sheet |
| Bảo mật | PIN 6 số (PBKDF2), tự khóa, khóa tạm khi nhập sai nhiều lần, mã khôi phục 12 ký tự |

## Triển khai lần đầu (một lần)

1. Vào **Settings › General › Danger Zone › Change visibility** của repo, chuyển sang **Public** (repo chỉ chứa mã nguồn chung, không có dữ liệu).
2. Vào **Settings › Pages**, mục *Build and deployment › Source*, chọn **GitHub Actions**.
3. Vào tab **Actions**, chạy lại workflow *Deploy to GitHub Pages* (hoặc push một commit). Sau khoảng 1 phút app có ở `https://<tài-khoản>.github.io/eam-pwa/`.

## Cài lên iPhone

1. Mở **Safari** (bắt buộc Safari), vào địa chỉ trên.
2. Bấm nút **Chia sẻ** › **Thêm vào MH chính** › **Thêm**.
3. Mở app từ biểu tượng *Thiết bị* trên màn hình chính, tạo PIN, **ghi mã khôi phục ra giấy**.
4. Từ đây app chạy offline. Mọi thao tác nên làm trong app đã cài, không dùng tab Safari: Safari và app cài có vùng lưu trữ riêng.

> **Không đổi địa chỉ web sau khi đã cài.** Dữ liệu gắn với địa chỉ này. Nếu buộc phải đổi (đổi tên repo, đổi tài khoản), hãy sao lưu trước rồi khôi phục ở app mới.

## Sao lưu

- Thêm › Dữ liệu › **Sao lưu đầy đủ** → chọn *Lưu vào Tệp* › *Trên iPhone* hoặc AirDrop sang máy tính nội bộ. App nhắc khi quá 7 ngày chưa sao lưu.
- File sao lưu **không mã hóa**: cất giữ theo quy định tài liệu mật, không đưa lên cloud.
- Bản sao lưu không chứa PIN; khôi phục giữ nguyên PIN của máy đang dùng.

## Cập nhật phiên bản

Push lên nhánh `main` → GitHub Actions tự build và đăng. Lần mở app kế tiếp có mạng sẽ hiện thông báo *Có phiên bản mới* → bấm **Cập nhật**. Dữ liệu không bị ảnh hưởng.

## Phát triển

```bash
npm install
npm run dev      # chạy thử trên máy tính
npm run build    # build vào dist/
```

Công nghệ: React 18 + TypeScript + Vite, Dexie (IndexedDB), vite-plugin-pwa (Workbox), ExcelJS, qrcode, jsQR.

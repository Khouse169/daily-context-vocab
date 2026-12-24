# Daily Context Vocab

Extension cá nhân lưu từ vựng tiếng Anh trong ngữ cảnh và tạo bài học hằng ngày.

## Tải extension và sử dụng

Tải bản mới nhất tại **[GitHub Releases](https://github.com/Khouse169/daily-context-vocab/releases/latest)**:

- **[Tải cho Edge](https://github.com/Khouse169/daily-context-vocab/releases/latest/download/daily-context-vocab-edge.zip)**
- **[Tải cho Chrome](https://github.com/Khouse169/daily-context-vocab/releases/latest/download/daily-context-vocab-chrome.zip)**

Bản tải đã build sẵn, không cần Node.js hoặc chạy mã nguồn.

1. Tải ZIP đúng trình duyệt và giải nén vào một thư mục cố định.
2. Mở `edge://extensions` hoặc `chrome://extensions`.
3. Bật **Developer mode** → **Load unpacked**, chọn thư mục vừa giải nén có file `manifest.json`.
4. Mở Daily Context Vocab trên thanh extension. Trong Settings, nhập key Gemini của chính bạn,
   nhấn **Find working model** hoặc **Test Connection**, rồi **Save**.
5. Chọn một từ/cụm từ tiếng Anh trên trang web, nhấn **Alt+S** để lưu và dùng **Generate study pack** để tạo bài học.

File ZIP không kèm API key hoặc dữ liệu học. Dịch vụ Gemini có quota và có thể tính phí theo
tài khoản của bạn. Để cập nhật bản ZIP, giải nén bản mới vào đúng thư mục đang cài rồi nhấn
**Reload**; giữ nguyên đường dẫn và extension để giữ dữ liệu. Bản tải từ GitHub cài bằng
Load unpacked, không phải bản phát hành trên Chrome Web Store hoặc Edge Add-ons.

## Phát triển và tự cập nhật trên máy

Yêu cầu Node.js 24, npm, Git, GitHub CLI và Edge trên Windows x64.

```powershell
npm ci
npm run workflow:setup
npm run install:edge
```

Mở `edge://extensions`, bật Developer mode và Load unpacked từ
`.output/edge-mv3`. Nếu extension đã được cài từ đúng thư mục này, chỉ nhấn
Reload một lần để bật cơ chế cập nhật. Không gỡ extension cũ: giữ cùng ID và
đường dẫn để giữ dữ liệu đã lưu. API key được nhập trong Settings của extension.

## Phát hành thay đổi

Commit các thay đổi vào `main`, rồi chạy:

```powershell
npm run release:edge
```

Quy trình chạy lần lượt:

1. Kiểm tra working tree sạch và quét secret trong lịch sử nhánh, mã nguồn.
2. Chạy kiểm thử, TypeScript, build Chrome/Edge và audit toàn bộ dependency, kể cả công cụ build.
3. Build bản Edge hỗ trợ reload vào thư mục tạm, rồi quét cả bản build.
4. Push duy nhất `main` lên `Khouse169/daily-context-vocab`.
5. Chờ GitHub Actions thành công.
6. Cập nhật `.output/edge-mv3`, ghi dấu phiên bản sau cùng.
7. Extension tự reload sau khoảng một phút, khi không đang tạo bài học.

Nếu kiểm tra, push hoặc CI thất bại, bản Edge đang dùng không được cập nhật.
Working tree phải sạch để code được test, push và cài đặt thuộc cùng một commit.
Lệnh phát hành không tự commit thay đổi.

`npm run install:edge` chỉ kiểm tra và cập nhật trên máy, bỏ qua GitHub. Dùng cho
lần thiết lập đầu hoặc khi cần kiểm tra cục bộ. `npm run verify` build vào
`.output/verify`, không ghi đè bản Edge đang dùng. Không chạy `npm run build:edge`
trực tiếp lên bản đang dùng nếu muốn duy trì cơ chế reload.

Reload giữ dữ liệu đã lưu nhưng có thể đóng side panel hoặc mất trạng thái chưa
lưu của giao diện. Đồng hồ kiểm tra chỉ chạy khi Edge mở; có thể chậm hơn khi máy
ngủ hoặc trình duyệt bận. Reload lần đầu vẫn cần thao tác thủ công.

## Kiểm tra và bảo mật

Nếu Generate báo HTTP 503, server của model có thể đang quá tải. Request tạo bài
học được thử lại tối đa 2 lần với thời gian chờ tăng dần, trong cùng giới hạn
timeout. Nếu vẫn lỗi, mở Settings → **Find working model** để thử tối đa 3 model
Flash từ danh sách Gemini hiện tại. Chỉ khi một model sinh JSON thành công,
giao diện mới chọn nó; nhấn **Save** để lưu lựa chọn. Phép thử có sử dụng quota
và không đảm bảo model sẽ luôn khả dụng sau đó. **Test Connection** của Gemini
cũng gọi thử sinh JSON thật, thay vì chỉ kiểm tra metadata của model.

```powershell
npm run verify
npm run security:scan
npm run security:audit
npm run test:reload
```

`test:reload` mở Edge headless bằng profile tạm, xác nhận việc đọc phiên bản mới
và reload thật, rồi đóng profile đó. Không dùng profile hoặc API key hằng ngày.

Hook `.githooks/pre-push` chặn push ngoài `main`, chạy quét secret, audit và kiểm tra
trước mỗi push khi đã chạy `workflow:setup`. Để push xong tự cập nhật Edge, dùng
`release:edge`; `git push` riêng lẻ chỉ chạy hook và CI.

Workflow GitHub tạo artifact Chrome/Edge sau khi test thành công. Các artifact
chỉ chứa file extension; bản hỗ trợ reload trên máy được build riêng. Không
upload profile trình duyệt, backup dữ liệu hoặc file `.env`. Xem [SECURITY.md](SECURITY.md)
về phạm vi bảo vệ và cách xử lý dependency bảo mật.

Chế độ sửa code trực tiếp vẫn có thể dùng `npm run dev` hoặc `npm run dev:edge`.
WXT có [cơ chế reload khi phát triển](https://wxt.dev/guide/resources/how-wxt-works).

## Tạo file tải về

Chạy `npm run package:downloads` để test, audit, build, đóng gói và quét secret.
Hai file ZIP cùng `SHA256SUMS.txt` nằm trong `.output/downloads`.
Quy trình dùng thư mục riêng, không ghi đè bản Edge đang dùng trên máy.

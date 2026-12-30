# StadiumPro — Hệ Thống Đặt Sân Vận Động Real-time

Nền tảng web Full-stack hỗ trợ tìm kiếm, giữ chỗ khung giờ theo thời gian thực (**Real-time**), đặt lịch định kỳ theo kỳ hạn, thanh toán chuyển khoản tự động qua **VietQR payOS**, xuất **Vé điện tử QR Check-in** và quản trị phân quyền **3 cấp độ** (*Khách hàng — Chủ sân — Admin*).

- **Tên miền triển khai:** `https://vientn.id.vn` / `https://www.vientn.id.vn`
- **API & Socket.IO:** `https://api.vientn.id.vn`
- **Môi trường Local:** Frontend `http://localhost:3000` | Backend `http://localhost:5000`

---

## Mục lục

1. [Ngôn ngữ, Công nghệ & Công cụ sử dụng](#1-ngôn-ngữ-công-nghệ--công-cụ-sử-dụng)
2. [Kiến trúc tổng thể hệ thống](#2-kiến-trúc-tổng-thể-hệ-thống)
3. [Cấu trúc thư mục dự án](#3-cấu-trúc-thư-mục-dự-án)
4. [Hệ thống phân quyền 3 cấp độ](#4-hệ-thống-phân-quyền-3-cấp-độ)
5. [Danh sách chức năng & Cách thức hoạt động](#5-danh-sách-chức-năng--cách-thức-hoạt-động)
6. [Luồng hoạt động của hệ thống](#6-luồng-hoạt-động-của-hệ-thống)
7. [Cấu trúc Database (PostgreSQL & Redis)](#7-cấu-trúc-database-postgresql--redis)
8. [Danh sách REST API & Socket.IO Events](#8-danh-sách-rest-api--socketio-events)
9. [Hướng dẫn cài đặt & Vận hành](#9-hướng-dẫn-cài-đặt--vận-hành)
10. [Tài khoản & Dữ liệu kiểm thử mẫu](#10-tài-khoản--dữ-liệu-kiểm-thử-mẫu)

---

## 1. Ngôn ngữ, Công nghệ & Công cụ sử dụng

### Ngôn ngữ lập trình
- **TypeScript 5+ / 7** (xuyên suốt cả Frontend & Backend, kiểm soát kiểu dữ liệu chặt chẽ)
- **SQL (PostgreSQL)** & **CSS (Tailwind CSS v4)**
- **PowerShell / Bash** (script khởi chạy & triển khai Docker)

### Frontend (`client/`)
| Công nghệ / Thư viện | Phiên bản | Vai trò |
| :--- | :--- | :--- |
| **Next.js (App Router + Turbopack)** | `16.5.0` | Framework React Full-stack (Cache Components, Partial Prefetching) |
| **React / React DOM** | `19.3.1` | Xây dựng giao diện SPA/SSR |
| **Tailwind CSS** | `4.3.3` | Thiết kế giao diện responsive (tông màu Emerald & Slate) |
| **Socket.IO Client** | `4.8.4` | Kết nối WebSocket thời gian thực nhận trạng thái khóa/đặt sân & thanh toán |
| **qrcode.react** | `4.2.0` | Render mã VietQR payOS & mã QR Check-in điện tử |
| **Lucide React** | `1.88.0` | Bộ icon giao diện |
| **shadcn / @base-ui/react** | `4.24.1` | Hệ thống UI component cơ sở |
| **Zod / React Hook Form / Framer Motion / Recharts** | — | Validate dữ liệu, form, hiệu ứng & biểu đồ |

### Backend (`server/`)
| Công nghệ / Thư viện | Phiên bản | Vai trò |
| :--- | :--- | :--- |
| **Node.js** | `22-alpine` | Môi trường runtime JavaScript phía server |
| **Express** | `5.3.0` | RESTful API server |
| **Socket.IO** | `4.8.4` | Phát sự kiện real-time tới từng phòng sân (`field:{id}:{date}`) & Admin |
| **Prisma ORM** | `6.19.3` | Quản lý schema, migration (`db push`), truy vấn & transaction PostgreSQL |
| **ioredis** | `6.1.1` | Giao tiếp Redis (khóa phân tán `SET NX EX`, Pub/Sub hết hạn, cache payOS) |
| **@payos/node** | `2.0.6` | Tạo link/QR thanh toán VietQR động & xác thực chữ ký Webhook payOS |
| **jsonwebtoken (JWT)** | `9.0.3` | Xác thực phiên đăng nhập & phân quyền theo vai trò |
| **bcryptjs** | `3.0.3` | Băm (hash) mật khẩu một chiều an toàn |
| **helmet & cors** | `8.3.0 / 2.8.6` | Bảo mật HTTP header & kiểm soát nguồn truy cập đa tên miền |
| **tsx** | `4.23.15` | Thực thi trực tiếp TypeScript không cần bước biên dịch trung gian |

### Cơ sở dữ liệu, Hạ tầng & Công cụ DevOps
- **PostgreSQL 16 (`postgres:16-alpine`)**: Cơ sở dữ liệu quan hệ chính, lưu bền vững trong Docker volume `pgdata`.
- **Redis 7 (`redis:7-alpine`)**: Cơ sở dữ liệu in-memory với cấu hình `--notify-keyspace-events Ex` để tự bắn sự kiện khi khóa giữ chỗ hết TTL.
- **Docker & Docker Compose**: Đóng gói và vận hành đồng bộ 5 container (`stadium_postgres`, `stadium_redis`, `stadium_server`, `stadium_client`, `stadium_tunnel`).
- **Cloudflare DNS & Cloudflare Tunnel (`cloudflared`)**: Đưa website từ Docker ra tên miền thật `https://vientn.id.vn` với chứng chỉ SSL HTTPS miễn phí, hỗ trợ WebSocket & Webhook payOS.

---

## 2. Kiến trúc tổng thể hệ thống

```mermaid
flowchart LR
    User["Trình duyệt Khách hàng / Chủ sân / Admin"]
    CF["Cloudflare Edge (HTTPS + DNS)"]
    Tunnel["stadium_tunnel (cloudflared)"]
    Client["stadium_client (Next.js 16 :3000)"]
    Server["stadium_server (Express + Socket.IO :5000)"]
    PG[("stadium_postgres (PostgreSQL 16 :5432)")]
    Redis[("stadium_redis (Redis 7 :6379)")]
    PayOS["Cổng thanh toán payOS (VietQR + Webhook)"]

    User -->|HTTPS / WSS| CF
    CF --> Tunnel
    Tunnel -->|"vientn.id.vn"| Client
    Tunnel -->|"api.vientn.id.vn"| Server
    Client <-->|"REST API + Socket.IO"| Server
    Server <-->|"Prisma ORM"| PG
    Server <-->|"Lock 5p + PubSub + Cache"| Redis
    Server <-->|"Tạo QR & Nhận Webhook"| PayOS
```

---

## 3. Cấu trúc thư mục dự án

```text
D:\SVD\stadium-pro\
├── docker-compose.yml            # Định nghĩa 5 container: postgres, redis, server, client, cloudflared
├── start-domain.ps1              # Script PowerShell khởi chạy nhanh toàn hệ thống + Tunnel
├── README.md                     # Tài liệu kỹ thuật & hướng dẫn vận hành
├── cloudflared/                  # Cấu hình & chứng chỉ Cloudflare Tunnel (config.yml, cert.pem, *.json)
├── server/
│   ├── Dockerfile                # Tự động prisma generate, db push và chạy Express server
│   ├── .dockerignore
│   ├── .env                      # Biến môi trường (DATABASE_URL, REDIS_URL, JWT_SECRET, PAYOS_*)
│   ├── package.json
│   ├── prisma/
│   │   ├── schema.prisma         # Định nghĩa 11 model & 5 enum PostgreSQL
│   │   └── seed.ts               # Dữ liệu mẫu (3 cấp độ user, 4 cụm sân đủ 6 môn, voucher, addons)
│   └── src/
│       ├── index.ts              # Toàn bộ REST API, Middleware RBAC, Socket.IO, Cron hủy đơn quá hạn
│       └── lib/
│           ├── prisma.ts         # PrismaClient singleton
│           ├── redis.ts          # Kết nối Redis & Redis Subscriber kèm retryStrategy
│           └── chatbot.ts        # Engine AI Support tra cứu DB, trả link sản phẩm & phát hiện mục chưa có
└── client/
    ├── Dockerfile                # Build tối ưu Next.js production (nhận NEXT_PUBLIC_* build args)
    ├── .dockerignore             # Loại trừ node_modules, .next, .env.local khỏi Docker context
    ├── next.config.ts
    ├── package.json
    └── src/
        ├── lib/
        │   ├── config.ts         # Tự động chọn API/Socket URL theo tên miền (vientn.id.vn vs localhost)
        │   └── socket.ts         # Socket.IO client cấu hình auto-reconnect
        ├── components/
        │   ├── Navbar.tsx        # Thanh điều hướng 2 tầng, dropdown 6 môn, hiển thị vai trò & đăng xuất
        │   ├── Footer.tsx        # Chân trang liên kết nhanh & hotline
        │   └── ChatWidget.tsx    # Khung chat AI Support hiển thị link sản phẩm bấm trực tiếp
        └── app/
            ├── layout.tsx        # Root Layout gắn ChatWidget toàn trang
            ├── page.tsx          # Trang chủ: Hero tìm kiếm 3 cột + lọc 6 bộ môn + danh sách cụm sân
            ├── login/page.tsx    # Đăng nhập / Đăng ký (chọn Khách hàng hoặc Chủ sân)
            ├── stadiums/[slug]/page.tsx  # Chi tiết sân: Đặt 1 lần (Real-time) / Đặt định kỳ / Addons / Đánh giá
            ├── checkout/[id]/page.tsx    # Thanh toán VietQR payOS, đếm ngược 15p, Voucher, Vé điện tử QR
            ├── my-bookings/page.tsx      # Vé của tôi (Đặt lẻ + Định kỳ), tra cứu mã SP.../DK..., mở QR
            ├── admin/page.tsx            # Khu vực Chủ sân & Admin (Bảng lịch biểu, 1 lần, Định kỳ, Sân, Users)
            ├── about/page.tsx            # Giới thiệu hệ thống
            ├── policy/page.tsx           # Chính sách giữ chỗ, hủy sân, hoàn tiền & bảo mật
            ├── terms/page.tsx            # Điều khoản sử dụng
            ├── for-owners/page.tsx       # Dành cho chủ sân & Đặt lịch dùng thử
            └── contact/page.tsx          # Trang Liên hệ gửi yêu cầu trực tiếp về Admin
```

---

## 4. Hệ thống phân quyền 3 cấp độ

Hệ thống áp dụng kiểm soát truy cập theo vai trò (**RBAC**) bằng **JWT** ở cả lớp Middleware Backend (`requireAuth`, `requireAdmin`, `requireAdminOnly`, `canManageStadium`) lẫn lớp Giao diện Frontend:

| Cấp độ (`Role`) | Quyền truy cập & Thao tác | Giới hạn bảo mật |
| :--- | :--- | :--- |
| **Khách hàng (`USER`)** | Tìm kiếm & lọc sân, giữ chỗ Real-time, đặt sân 1 lần / định kỳ, chọn dịch vụ đi kèm, áp mã giảm giá, thanh toán VietQR, xem **Vé của tôi**, gửi đánh giá sân, gửi liên hệ. | Bị chặn (`403 Forbidden`) tại toàn bộ API `/api/admin/*`. Không thấy mục Quản trị trên Navbar. |
| **Chủ sân (`OWNER`)** | Có không gian quản lý riêng tại `/admin` **giới hạn chặt trong các cụm sân mình sở hữu (`stadium.ownerId === user.id`)**: xem Bảng lịch biểu, quản lý đơn đặt lẻ, duyệt/từ chối/hủy hợp đồng định kỳ, quét QR Check-in, xem doanh thu riêng, **tạo cụm sân mới, thêm sân con, bật/tạm ngưng sân của mình**. | Bị chặn (`403 Forbidden`) nếu thao tác sang sân/đơn của chủ sân khác, hoặc truy cập API quản lý tài khoản (`/api/admin/users`) & yêu cầu toàn sàn (`/api/admin/inquiries`). |
| **Admin (`ADMIN`)** | **Toàn quyền quản trị hệ thống**: xem & quản lý mọi cụm sân, bảng lịch biểu, đơn đặt lẻ, hợp đồng định kỳ của tất cả chủ sân; tạo sân và gán chủ sở hữu; xem & xử lý **Yêu cầu Chủ sân / Liên hệ**; dùng mục **Tài khoản & Phân quyền** để nâng/đổi vai trò (`USER` ↔ `OWNER` ↔ `ADMIN`). | Không thể tự hạ quyền `ADMIN` của chính mình; người dùng ngoài không thể tự đăng ký vai trò `ADMIN`. |

---

## 5. Danh sách chức năng & Cách thức hoạt động

### 5.1. Tìm kiếm & Lọc sân đa bộ môn (`/`)
- Hỗ trợ đủ **6 bộ môn**: **Bóng đá** (Sân 5, Sân 7, Sân 11), **Tennis**, **Golf**, **Cầu lông**, **Bóng bàn**, **Pickleball**.
- **Dropdown "Danh sách sân bãi"** trên Navbar và **Thanh tìm kiếm 3 cột** (Loại sân | Tên sân/Địa chỉ | Khu vực có gợi ý) truy vấn trực tiếp `GET /api/stadiums` (hỗ trợ lọc `sportType`, `q`, `area`, hiển thị điểm đánh giá trung bình thực tế từ bảng `Review`).

### 5.2. Đặt sân theo 1 lần với khóa giữ chỗ Real-time 5 phút (`/stadiums/[slug]`)
- **Cơ chế chống tranh chấp khung giờ (Concurrency Control):**
  1. Khi khách bấm chọn 1 khung giờ, Client phát sự kiện Socket.IO `slot:lock`.
  2. Server kiểm tra: khung giờ chưa qua giờ hiện tại, chưa có trong PostgreSQL, và khách chưa vượt quá giới hạn **tối đa 4 khung giờ giữ cùng lúc**.
  3. Server thực thi lệnh nguyên tử Redis `SET lock:{fieldId}:{date}:{startTime} {clientId} EX 300 NX`:
     - Nếu thành công (`OK`): phát `slot:locked` tới phòng `field:{fieldId}:{date}` → trình duyệt của khách hiện màu xanh lá kèm đồng hồ đếm ngược `05:00`; toàn bộ trình duyệt khác đang xem cùng sân lập tức chuyển sang màu vàng khóa 🔒.
     - Nếu thất bại (có người vừa bấm trước vài mili-giây): trả `slot:lock_failed` báo khung giờ đã có người chọn.
  4. Khi hết 5 phút, Redis Keyspace Notification (`__keyevent@0__:expired`) tự động thông báo cho Server phát `slot:unlocked` để mở lại ô trống trên mọi màn hình.
- **Tính giá giờ vàng (`PriceRule`) & Dịch vụ đi kèm (`AddonService`):**
  - Tự động áp dụng giá giờ cao điểm theo ngày trong tuần và khung giờ (tính toán chuẩn phía Server để chống sửa giá từ trình duyệt).
  - Cho phép đặt **nhiều khung giờ** và chọn kèm dịch vụ (*nước khoáng, trọng tài, bóng + áo pitch*) trong cùng một đơn.
  - Chặn spam: mỗi tài khoản đăng nhập chỉ được có tối đa **3 đơn `PENDING`** chưa thanh toán cùng lúc.

### 5.3. Thanh toán VietQR payOS tự động & Xử lý quá hạn / thanh toán muộn (`/checkout/[id]`)
- **Đếm ngược thanh toán 15 phút:** Mỗi đơn `PENDING` có hạn thanh toán 15 phút (`paymentExpiresAt`).
- **Tự động hủy đơn bỏ ngang (Background Job):** Cứ mỗi 60 giây, Server quét các đơn `PENDING` quá 15 phút → đổi trạng thái sang `CANCELLED`, hoàn lại lượt `Voucher` đã dùng và phát `slot:cancelled` qua Socket.IO để giải phóng sân. Khách cũng có thể bấm **"Hủy đơn & giải phóng khung giờ"** thủ công.
- **Áp mã giảm giá (`Voucher`):** Kiểm tra hạn dùng, số lượt tối đa (`usedCount < maxUses`), chống áp lặp cùng 1 mã trên cùng đơn, tự hoàn lượt nếu đổi mã khác hoặc hủy đơn.
- **Tích hợp payOS SDK v2 (`@payos/node`):**
  - Tạo mã VietQR động qua `payos.paymentRequests.create(...)`, cache link trong Redis theo `(bookingId, amount)` và lưu ánh xạ `payos:order:{orderCode} -> booking.id` để áp mã giảm giá đổi giá vẫn tạo lại mã QR mới không bị trùng `orderCode`.
  - Khi tiền về tài khoản, Webhook `POST /api/webhooks/payos` xác thực chữ ký checksum (`payos.webhooks.verify`), cập nhật đơn sang `CONFIRMED` và phát Socket.IO `payment:success:{bookingId}` (kèm polling dự phòng 8 giây) để màn hình Checkout tự động chuyển sang **Vé điện tử QR Check-in**.
  - **Xử lý tình huống biên — Thanh toán muộn (`CONFLICT_REFUND_NEEDED`):** Nếu khách chuyển khoản sau khi đơn đã quá 15 phút bị hủy:
    - Nếu khung giờ **vẫn trống**: tự khôi phục vé sang `CONFIRMED` và khóa lịch.
    - Nếu khung giờ **đã có khách khác đặt**: chuyển sang trạng thái `CONFLICT_REFUND_NEEDED` (Cần hoàn tiền) và bật banner cảnh báo nổi bật trên Admin Dashboard để hoàn tiền 100%, tuyệt đối không gây trùng sân.

### 5.4. Đặt sân theo kỳ hạn (Định kỳ hàng tuần)
- Khách hàng chọn tab **Đặt sân theo kỳ hạn (Giảm 10%)** trên trang chi tiết sân → chọn các thứ cố định trong tuần (T2–CN), khung giờ, ngày bắt đầu và kỳ hạn (4 / 8 / 12 tuần) → sinh hợp đồng mã `DK...` ở trạng thái `PENDING` (chờ chủ sân chấp nhận).
- Chủ sân / Admin vào mục **List đặt sân định kỳ đang chờ chấp nhận**:
  - Bấm **Chấp nhận & Xếp lịch**: hệ thống kiểm tra trùng lịch tất cả các ngày; nếu có ngày trùng sẽ cảnh báo rõ danh sách ngày trùng và cho phép chọn bỏ qua ngày trùng để xếp các buổi còn lại; tự động sinh toàn bộ các buổi `Booking` (`CONFIRMED`) hiển thị trực tiếp lên **Bảng lịch biểu**.
  - Bấm **Từ chối** (kèm lý do) hoặc **Hủy hợp đồng định kỳ** (ở mục **List sân đang đặt định kỳ**) để tự động giải phóng toàn bộ các buổi tương lai chưa đá.

### 5.5. Bảng lịch biểu trực quan & Quét QR Check-in (`/admin`)
- **Bảng lịch biểu (Timetable Grid):** Ma trận *Sân con × 10 khung giờ (`06:00` → `21:30`)* lọc theo ngày và cụm sân, phân biệt màu rõ ràng: Trống / Đang giữ / Chờ thanh toán / Đặt 1 lần / Đã check-in / Đặt định kỳ. Bấm trực tiếp vào ô bất kỳ để xem thông tin khách, duyệt tay, Check-in hoặc hủy buổi.
- **Check-in nhanh tại quầy (`POST /api/admin/checkin`):** Nhập hoặc quét mã QR (`CHECKIN_SP...`) hoặc mã đơn (`SP...`). Tự động chặn đơn chưa thanh toán (`400`), chặn vé thuộc sân của chủ sân khác (`403`), và **chặn gian lận quét lặp lại vé đã Check-in (`409`)**.

### 5.6. Vé của tôi & Đánh giá sân (`/my-bookings`, `/stadiums/[slug]`)
- Người dùng đã đăng nhập xem toàn bộ lịch sử đặt lẻ & đặt định kỳ, mở lại mã QR Check-in, thanh toán tiếp hoặc tự hủy đơn `PENDING`.
- Khách vãng lai có thể tra cứu nhanh bằng mã đơn lẻ (`SP...`) hoặc mã định kỳ (`DK...`).
- Người dùng đã đăng nhập có thể chấm 1–5 sao và viết nhận xét cho cụm sân.

### 5.7. Trợ lý AI Support (`server/src/lib/chatbot.ts` & `ChatWidget.tsx`)
- Truy vấn trực tiếp dữ liệu thật từ PostgreSQL (sân, giá, khu vực, mã giảm giá, dịch vụ đi kèm) và chuẩn hóa tiếng Việt không dấu.
- Hỗ trợ lọc kết hợp nhiều tiêu chí: **bộ môn + khu vực + ngân sách** (ví dụ: *"tìm sân 7 ở Cầu Giấy"*, *"sân dưới 150k"*, *"sân bóng bàn"*).
- **Trả kèm đường link sản phẩm bấm được trực tiếp** (`/stadiums/<slug>`, `/?sport=...`, `/my-bookings`, `/for-owners#demo`, `/policy`, `/contact`...).
- **Nhận diện chính xác nội dung KHÔNG CÓ trên website (`found: false`):** Nếu khách hỏi môn chưa hỗ trợ (*bóng rổ, bóng chuyền, bể bơi, gym, bi-a...*), tỉnh/quận chưa có sân (*Đà Nẵng, Hải Phòng...*), mức giá quá thấp (*dưới 50k*), hoặc sản phẩm ngoài phạm vi (*bán giày, mua laptop...*) → thông báo trung thực là **chưa có / không có trên website** thay vì trả lời sai lệch.

### 5.8. Các trang thông tin, Đối tác Chủ sân & Liên hệ
- `/about` (Giới thiệu), `/policy` (Chính sách giữ chỗ & hoàn tiền), `/terms` (Điều khoản sử dụng).
- `/for-owners` (Dành cho chủ sân & Form **Đặt Lịch Dùng Thử** lưu vào DB, hiển thị real-time tại tab *Yêu cầu Chủ sân & Liên hệ* của Admin).
- `/contact` (Form liên hệ hỗ trợ lưu trực tiếp vào DB để Admin theo dõi & đánh dấu đã xử lý).

---

## 6. Luồng hoạt động của hệ thống

### Luồng 1: Đặt sân theo 1 lần Real-time & Thanh toán VietQR payOS

```mermaid
sequenceDiagram
    actor K as Khách hàng
    participant FE as Frontend (Next.js)
    participant BE as Backend (Express + Socket.IO)
    participant R as Redis 7
    participant DB as PostgreSQL 16
    participant P as payOS

    K->>FE: Chọn sân con, ngày & bấm khung giờ
    FE->>BE: emit("slot:lock", fieldId, date, startTime)
    BE->>DB: Kiểm tra khung giờ chưa bị đặt
    BE->>R: SET lock:{fieldId}:{date}:{time} {clientId} EX 300 NX
    R-->>BE: OK (khóa 5 phút)
    BE-->>FE: Broadcast "slot:locked" tới mọi trình duyệt đang xem sân

    K->>FE: Chọn dịch vụ đi kèm & bấm "Tiếp tục thanh toán"
    FE->>BE: POST /api/bookings (JWT + startTimes + addonItems)
    BE->>DB: Transaction kiểm tra trùng, tính giá giờ vàng & tạo Booking (PENDING)
    BE->>R: DEL lock:...
    BE-->>FE: Trả booking + Broadcast "slot:booked"

    FE->>BE: POST /api/bookings/:id/payos-link
    BE->>P: paymentRequests.create(orderCode, amount)
    P-->>BE: Trả qrCode + checkoutUrl
    BE-->>FE: Hiển thị mã VietQR & đếm ngược 15 phút

    K->>P: Quét mã chuyển khoản ngân hàng
    P->>BE: POST /api/webhooks/payos (chữ ký checksum)
    BE->>DB: Cập nhật status = CONFIRMED (hoặc CONFLICT_REFUND_NEEDED nếu muộn & trùng)
    BE-->>FE: emit("payment:success:{id}") -> Tự động hiện Vé điện tử QR
```

### Luồng 2: Đặt sân theo kỳ hạn (Định kỳ) & Chủ sân duyệt lịch

```mermaid
sequenceDiagram
    actor K as Khách hàng
    actor O as Chủ sân / Admin
    participant BE as Backend API
    participant DB as PostgreSQL 16

    K->>BE: POST /api/recurring-bookings (Thứ T3/T5, 18:30, 4 tuần)
    BE->>DB: Tính giá giảm 10% & lưu RecurringBooking (status = PENDING)
    BE-->>O: Cập nhật real-time mục "List đặt sân định kỳ chờ chấp nhận"

    O->>BE: PATCH /api/admin/recurring-bookings/:id/approve
    BE->>DB: Kiểm tra trùng lịch các ngày trong kỳ hạn
    BE->>DB: Transaction tạo tất cả buổi Booking (CONFIRMED) & đổi hợp đồng -> ACTIVE
    BE-->>O: Hiển thị các buổi "Định kỳ" lên Bảng lịch biểu & "List sân đang đặt định kỳ"
```

---

## 7. Cấu trúc Database (PostgreSQL & Redis)

### 7.1. Sơ đồ quan hệ thực thể PostgreSQL (11 Bảng, 5 Enum)

```mermaid
erDiagram
    User ||--o{ Stadium : "owns (ownerId)"
    User ||--o{ Booking : "places"
    User ||--o{ RecurringBooking : "requests"
    User ||--o{ Review : "writes"
    User ||--o{ Notification : "receives"

    Stadium ||--o{ Field : "has"
    Stadium ||--o{ Review : "receives"

    Field ||--o{ PriceRule : "has"
    Field ||--o{ Booking : "booked_in"
    Field ||--o{ RecurringBooking : "scheduled_in"
```

#### Danh sách các Enum trong [schema.prisma](file:///D:/SVD/stadium-pro/server/prisma/schema.prisma)
- **`Role`**: `USER`, `STAFF`, `OWNER`, `ADMIN`
- **`SportType`**: `FOOTBALL_5`, `FOOTBALL_7`, `FOOTBALL_11`, `PICKLEBALL`, `TENNIS`, `BADMINTON`, `GOLF`, `TABLE_TENNIS`
- **`BookingStatus`**: `PENDING`, `CONFIRMED`, `CHECKED_IN`, `COMPLETED`, `CANCELLED`, `CONFLICT_REFUND_NEEDED`
- **`DiscountType`**: `PERCENTAGE`, `FIXED`
- **`RecurringStatus`**: `PENDING`, `ACTIVE`, `REJECTED`, `CANCELLED`

#### Chi tiết các bảng dữ liệu PostgreSQL
| Bảng (`Model`) | Các trường chính | Mục đích lưu trữ |
| :--- | :--- | :--- |
| **`User`** | `id`, `email` *(unique)*, `passwordHash`, `fullName`, `phone`, `role` | Tài khoản 3 cấp độ (`USER`, `OWNER`, `ADMIN`) |
| **`Stadium`** | `id`, `ownerId`, `name`, `slug` *(unique)*, `address`, `city`, `district`, `images[]`, `amenities[]`, `isActive` | Thông tin cụm sân vận động & chủ sở hữu |
| **`Field`** | `id`, `stadiumId`, `name`, `sportType`, `basePrice`, `isActive` | Từng sân con trong cụm sân (sân 5, sân 7, Tennis, Golf...) |
| **`PriceRule`** | `id`, `fieldId`, `dayOfWeek[]`, `startTime`, `endTime`, `price` | Quy tắc giá giờ vàng theo thứ & khung giờ |
| **`AddonService`** | `id`, `name`, `price`, `unit`, `isActive` | Dịch vụ đi kèm (nước uống, trọng tài, bóng + áo pitch) |
| **`Voucher`** | `id`, `code` *(unique)*, `description`, `discountType`, `value`, `maxUses`, `usedCount`, `expiresAt` | Mã giảm giá theo `%` hoặc số tiền cố định |
| **`Booking`** | `id`, `bookingCode` *(unique)*, `userId`, `fieldId`, `date`, `startTime`, `endTime`, `totalPrice`, `discountAmount`, `finalPrice`, `addons` *(JSON)*, `status`, `qrCheckInToken` *(unique)* | Đơn đặt sân lẻ & các buổi sinh ra từ hợp đồng định kỳ (index `[fieldId, date]`) |
| **`RecurringBooking`** | `id`, `contractCode` *(unique)*, `userId`, `fieldId`, `daysOfWeek[]`, `startTime`, `endTime`, `startDate`, `endDate`, `weeks`, `totalSessions`, `totalPrice`, `status` | Hợp đồng đặt sân cố định theo kỳ hạn |
| **`Review`** | `id`, `userId`, `stadiumId`, `rating`, `comment`, `createdAt` | Đánh giá sao & nhận xét cụm sân |
| **`Notification`** | `id`, `userId`, `title`, `message`, `type`, `isRead`, `createdAt` | Lưu yêu cầu Liên hệ (`CONTACT`), Hợp tác chủ sân (`OWNER_PARTNER`), Dùng thử (`TRIAL_DEMO`) |
| **`Article`** | `id`, `title`, `slug` *(unique)*, `thumbnail`, `summary`, `content` | Cấu trúc dự phòng cho tin tức/bài viết thể thao |

### 7.2. Cấu trúc Key trong Redis 7
| Mẫu Key | TTL | Mục đích |
| :--- | :--- | :--- |
| `lock:{fieldId}:{date}:{startTime}` | `300s` (5 phút) | Khóa giữ chỗ khung giờ Real-time (kích hoạt sự kiện hết hạn `__keyevent@0__:expired`) |
| `payos:link:{bookingId}:{amount}` | `900s` (15 phút) | Cache mã VietQR & link thanh toán payOS theo đúng số tiền |
| `payos:order:{orderCode}` | `86400s` (24 giờ) | Ánh xạ `orderCode` payOS ngược về `booking.id` khi nhận Webhook |
| `payos:used:{bookingId}` | `86400s` (24 giờ) | Đánh dấu đơn đã từng tạo mã payOS để cấp `orderCode` mới nếu giá thay đổi sau khi áp Voucher |

---

## 8. Danh sách REST API & Socket.IO Events

### REST APIs (`http://localhost:5000/api`)
- **Hệ thống & Sân bãi:**
  - `GET /api/health` — Kiểm tra tình trạng Backend, PostgreSQL và Redis
  - `GET /api/stadiums` — Lấy danh sách sân (lọc theo `sportType`, `q`, `area`, `city`)
  - `GET /api/stadiums/:slug` — Chi tiết cụm sân, sân con, `priceRules`, đánh giá
  - `POST /api/stadiums/:slug/reviews` *(Auth)* — Gửi đánh giá cụm sân
  - `GET /api/fields/:fieldId/slots?date=` — Trạng thái lịch trống kết hợp PostgreSQL + Redis
  - `GET /api/addons` — Danh sách dịch vụ đi kèm
- **Đặt sân, Voucher & Thanh toán:**
  - `POST /api/vouchers/validate` — Kiểm tra mã giảm giá
  - `POST /api/bookings` — Tạo đơn đặt sân (hỗ trợ đa khung giờ & dịch vụ đi kèm)
  - `GET /api/bookings/my` — Lịch sử đơn của tài khoản hoặc tra cứu `?code=SP...`
  - `GET /api/bookings/:id` — Chi tiết đơn & `paymentExpiresAt`
  - `POST /api/bookings/:id/apply-voucher` — Áp mã giảm giá vào đơn `PENDING`
  - `POST /api/bookings/:id/cancel` — Khách tự hủy đơn `PENDING` & mở lại sân
  - `POST /api/bookings/:id/confirm-payment` — Xác nhận thanh toán nhanh (mô phỏng)
  - `POST /api/bookings/:id/payos-link` — Tạo mã VietQR động qua payOS
  - `POST /api/webhooks/payos` — Webhook xác thực thanh toán tự động từ payOS
- **Đặt sân theo kỳ hạn (Định kỳ):**
  - `POST /api/recurring-bookings` — Gửi yêu cầu đặt sân định kỳ
  - `GET /api/recurring-bookings/my` — Xem hợp đồng định kỳ của tôi hoặc tra cứu `?code=DK...`
- **Tài khoản & Hỗ trợ:**
  - `POST /api/auth/register` — Đăng ký (`USER` hoặc `OWNER`)
  - `POST /api/auth/login` — Đăng nhập nhận JWT
  - `GET /api/auth/me` *(Auth)* — Xác thực thông tin người dùng hiện tại
  - `POST /api/chat` — Trợ lý AI Support trả lời + trả `links[]` + `found`
  - `POST /api/contact` — Gửi yêu cầu liên hệ hỗ trợ
  - `POST /api/owner-requests` — Đăng ký hợp tác chủ sân / đặt lịch dùng thử
- **Quản lý Chủ sân (`OWNER` — theo sân của mình) & Quản trị (`ADMIN` — tất cả):**
  - `GET /api/admin/dashboard` — Thống kê KPI & danh sách đơn đặt sân
  - `GET /api/admin/schedule?date=&stadiumId=` — Bảng lịch biểu trực quan theo ngày
  - `PATCH /api/admin/bookings/:id/status` — Cập nhật trạng thái đơn (`CONFIRMED`, `CHECKED_IN`, `COMPLETED`, `CANCELLED`)
  - `POST /api/admin/checkin` — Quét / nhập mã QR Check-in nhanh tại quầy
  - `GET /api/admin/recurring-bookings` — Danh sách định kỳ (`PENDING` / `ACTIVE`)
  - `PATCH /api/admin/recurring-bookings/:id/approve|reject|cancel` — Duyệt / từ chối / hủy định kỳ
  - `GET /api/admin/stadiums`, `POST /api/admin/stadiums`, `POST /api/admin/stadiums/:id/fields`, `PATCH /api/admin/stadiums/:id/toggle` — Quản lý cụm sân & sân con
- **Chỉ dành riêng cho `ADMIN`:**
  - `GET /api/admin/users`, `PATCH /api/admin/users/:id/role` — Quản lý tài khoản & phân quyền 3 cấp độ
  - `GET /api/admin/inquiries`, `PATCH /api/admin/inquiries/:id/read` — Xem & xử lý yêu cầu Liên hệ / Chủ sân / Dùng thử

### Socket.IO Events
- **Client → Server:** `join:field`, `leave:field`, `slot:lock`, `slot:unlock`, `admin:join`, `admin:leave`
- **Server → Client:** `slot:locked`, `slot:unlocked`, `slot:lock_failed`, `slot:booked`, `slot:cancelled`, `payment:success:{bookingId}`, `booking:expired:{bookingId}`, `admin:booking_updated`

---

## 9. Hướng dẫn cài đặt & Vận hành

### Biến môi trường cần thiết (`server/.env`)
```env
DATABASE_URL="postgresql://postgres:password123@postgres:5432/stadiumpro?schema=public"
REDIS_URL="redis://redis:6379"
PORT=5000
JWT_SECRET="<YOUR_JWT_SECRET>"
CLIENT_URL="https://vientn.id.vn,https://www.vientn.id.vn,http://localhost:3000"
PAYOS_CLIENT_ID="<YOUR_PAYOS_CLIENT_ID>"
PAYOS_API_KEY="<YOUR_PAYOS_API_KEY>"
PAYOS_CHECKSUM_KEY="<YOUR_PAYOS_CHECKSUM_KEY>"
```

### Cách 1: Chạy trọn gói bằng Docker (Local + Tên miền `vientn.id.vn`)
1. Mở **Docker Desktop**.
2. Chạy lệnh trong PowerShell:
   ```powershell
   cd D:\SVD\stadium-pro
   .\start-domain.ps1
   ```
   *(Hoặc chạy `docker compose up -d --build` khi vừa cập nhật mã nguồn.)*
3. Nạp dữ liệu mẫu (chỉ cần chạy lần đầu khi database trống):
   ```powershell
   docker exec stadium_server npx tsx prisma/seed.ts
   ```
4. Dừng hệ thống:
   ```powershell
   docker compose down
   ```

### Cách 2: Chạy chế độ phát triển (Dev Hot-Reload)
```powershell
# 1. Chỉ bật PostgreSQL & Redis
cd D:\SVD\stadium-pro
docker compose stop server client cloudflared
docker compose up -d postgres redis

# 2. Terminal 1 — Backend (http://localhost:5000)
cd D:\SVD\stadium-pro\server
npm run dev

# 3. Terminal 2 — Frontend (http://localhost:3000)
cd D:\SVD\stadium-pro\client
npm run dev
```

### Cách 3: Triển khai lên VPS Ubuntu chạy 24/7
1. Cài Docker trên VPS Ubuntu: `curl -fsSL https://get.docker.com | sh`
2. Đóng gói & copy dự án (kèm `server/.env` và thư mục `cloudflared/`):
   ```powershell
   cd D:\SVD
   tar --exclude="node_modules" --exclude=".next" -czf stadium-pro.tar.gz stadium-pro
   scp stadium-pro.tar.gz root@<IP_VPS>:/root/
   ```
3. Giải nén và chạy trên VPS:
   ```bash
   cd /root && tar -xzf stadium-pro.tar.gz && cd stadium-pro
   docker compose up -d --build
   docker exec stadium_server npx tsx prisma/seed.ts
   ```
4. Tắt container trên máy cá nhân (`docker compose down`) để VPS chạy độc lập 24/7.

---

## 10. Tài khoản & Dữ liệu kiểm thử mẫu

| Vai trò | Email | Mật khẩu | Phạm vi dữ liệu mẫu |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@stadiumpro.vn` | `Admin@123` | Quản lý toàn bộ 4 cụm sân, tài khoản & yêu cầu |
| **Chủ sân 1** | `chusan1@stadiumpro.vn` | `Owner@123` | Tổ hợp Sân vận động Mỹ Đình Pro, Cầu Giấy Sports Arena |
| **Chủ sân 2** | `chusan2@stadiumpro.vn` | `Owner@123` | CLB Tennis & Cầu Lông Tây Hồ Center, Saigon Golf 3D & Bóng Bàn Hub |
| **Khách hàng** | `khachhang@gmail.com` | `User@123` | Đặt sân, thanh toán, xem Vé của tôi & đánh giá |

- **Mã giảm giá test:** `STADIUM30` *(Giảm 30% giá trị đơn đặt sân)*
- **Webhook payOS:** `https://api.vientn.id.vn/api/webhooks/payos`

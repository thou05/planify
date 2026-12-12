# Kế hoạch Thiết kế Ma trận Quyền Thao tác & Hiển thị theo Cấp Phân quyền (RBAC & Visibility Spec)

> **Dự án:** Planify (`e:\VisualStudioCode\planify`)  
> **Phạm vi:** Toàn bộ Backend (NestJS + Supabase) & Frontend (Next.js App Router) — Cấp Workspace & Cấp Board  
> **Nguyên tắc cốt lõi:** **Defense-in-Depth (Phòng vệ nhiều tầng)** — Mọi quyền đều phải được thực thi chặt chẽ ở **Backend API (Source of Truth)** và đồng bộ **ẩn/khóa hoàn toàn ở Frontend UI**, tuyệt đối tách biệt **Thành viên chính thức Workspace (`isWorkspaceMember = true`)** với **Khách ngoài Workspace (`isGuest = true`)** và **Người ngoài trên bảng Công khai (`isPublicNonMember = true`)**.

---

## 1. Tổng quan, Kiến trúc & Ma trận Quyền Toàn diện

### 1.1. Định nghĩa Chính xác các Cấp Phân quyền

#### A. Cấp Workspace
1. **`WS OWNER`**: Chủ sở hữu (`workspaces.owner_id === userId`). Toàn quyền Workspace, bao gồm xóa Workspace và chuyển giao quyền sở hữu; tự động có quyền `Board ADMIN` trên mọi Bảng thuộc Workspace (kể cả `PRIVATE`).
2. **`WS ADMIN`**: Quản trị viên (`workspace_members.role === 'ADMIN'`). Quản lý thông tin Workspace, thành viên (trừ Owner/Admin khác), khách, lời mời; tự động có quyền `Board ADMIN` trên mọi Bảng thuộc Workspace (kể cả `PRIVATE`).
3. **`WS MEMBER`**: Thành viên chính thức (`workspace_members.role === 'MEMBER'`). Truy cập trang Workspace, tạo Bảng mới, xem danh sách thành viên/khách, xem hoạt động Workspace (chỉ thuộc các bảng mình có quyền đọc), xem các Bảng `WORKSPACE`/`PUBLIC` (và bảng `PRIVATE` nếu được mời vào `board_members`).
4. **`WS GUEST`**: Khách mời (`workspace_members` không tồn tại hoặc `role === 'GUEST'`, nhưng có mặt trong `board_members` của ≥ 1 bảng thuộc Workspace). **KHÔNG có quyền truy cập trang Không gian làm việc (`/workspaces/:id`)**, chỉ truy cập trực tiếp các Bảng được mời thông qua mục *"Các bảng dạng khách"* trên Dashboard/Sidebar.

#### B. Cấp Board (6 Cấp chuẩn)
1. **`WS Owner / WS Admin / Board Admin`**: Thành viên chính thức Workspace có quyền quản trị Bảng (`canManageBoard = true`, `canEdit = true`, `isGuest = false`). **Quy tắc bắt buộc:** Khách (`isGuest`) **KHÔNG được phép** gán vai trò `Board ADMIN` (muốn làm Admin bảng phải nâng cấp lên Thành viên Workspace trước).
2. **`WS Member Editor`**: Thành viên chính thức Workspace + `board_members.role IN ('EDITOR', 'MEMBER')` (`isWorkspaceMember = true`, `isGuest = false`, `canEdit = true`, `canManageBoard = false`, `canInviteMembers = true`).
3. **`Guest Editor`**: Khách ngoài Workspace + `board_members.role IN ('EDITOR', 'MEMBER')` (`isGuest = true`, `isWorkspaceMember = false`, `canEdit = true`, `canManageBoard = false`, **`canInviteMembers = false`**). Chỉ thao tác nội dung công việc trên bảng (Lists/Cards/Checklists/Labels/Assignees/Comments/Attachments/Relations trong phạm vi bảng được phép), **KHÔNG** truy cập công cụ vận hành nội bộ (Lịch sử Bảng/Thẻ, Thống kê, AI, Import/Export, Automation, Mời người khác, Lưu Template, Nhân bản Bảng, Gắn sao toàn bảng).
4. **`WS Member Viewer`**: Thành viên chính thức Workspace đang xem bảng `WORKSPACE`/`PUBLIC` (chưa vào `board_members`) hoặc có `board_members.role === 'VIEWER'` (`isWorkspaceMember = true`, `isGuest = false`, `canEdit = false`). Được xem nội dung, bình luận, xem Thống kê tổng quan (không Workload/AI/Export), xem Lịch sử hoạt động Bảng (đã lọc log quản trị nhạy cảm) & Thẻ, xem Live Presence, có thể Tự nhận quyền Editor (nếu `AUTO_WORKSPACE`) hoặc Gửi yêu cầu quyền Editor.
5. **`Guest Viewer`**: Khách ngoài Workspace + `board_members.role === 'VIEWER'` (`isGuest = true`, `isBoardMember = true`, `canEdit = false`). Chỉ xem nội dung bảng/thẻ, bình luận, và gửi yêu cầu quyền Editor; **KHÔNG** xem Lịch sử Bảng/Thẻ, Thống kê, Live Presence nội bộ, danh sách thành viên bảng.
6. **`Public Non-member`**: Người ngoài không thuộc Workspace & không thuộc Board truy cập bảng `PUBLIC` (`isPublicNonMember = true`, `isGuest = true`, `isBoardMember = false`, `canEdit = false`). **Chế độ Chỉ đọc tối giản (Read-only)**: chỉ xem nội dung thẻ (đã strip toàn bộ email), lọc theo từ khóa/nhãn/trạng thái/hạn chót. **KHÔNG** bình luận, **KHÔNG** gửi yêu cầu quyền Editor, **KHÔNG** xem Lịch sử, Thống kê, Live Presence, Thành viên.

---

### 1.2. Ma trận Quyền Cấp Workspace

| Chức năng / Endpoint / UI | WS OWNER | WS ADMIN | WS MEMBER | WS GUEST |
|---|:---:|:---:|:---:|:---:|
| Xem Workspace trong Dashboard/Sidebar (`GET /workspaces`) | ✅ Đầy đủ | ✅ Đầy đủ | ✅ Ẩn board PRIVATE không tham gia | ⚠️ Chỉ mục *Guest Boards*, chỉ bảng được mời, ẩn `owner.email` & `members` |
| Truy cập trang chi tiết Workspace (`GET /workspaces/:id`, `/workspaces/:id`) | ✅ | ✅ | ✅ | ❌ **403 Forbidden** (Redirect/hướng về Dashboard) |
| Tạo Bảng mới / Import Bảng mới (`POST /workspaces/:id/boards`, `import-board`) | ✅ | ✅ | ✅ | ❌ **403** & Ẩn nút |
| Xem tab **Bảng công việc** & **Bảng đã lưu trữ** (`boards/archived`) | ✅ + Khôi phục/Xóa mọi bảng | ✅ + Khôi phục/Xóa mọi bảng | ✅ (chỉ khôi phục/xóa bảng mình là Board Admin) | ❌ **403** & Ẩn |
| Xem tab **Thành viên & Khách** (Sub-tab Thành viên & Khách) | ✅ + Quản lý tất cả | ✅ + Quản lý Member/Guest (trừ Owner/Admin khác) | ✅ Chỉ xem (ẩn nút quản lý) | ❌ Ẩn & Backend trả `[]` |
| Sub-tab **Lời mời chờ** & Mời vào Workspace (`invites`) | ✅ | ✅ | ❌ 403 & Ẩn | ❌ 403 & Ẩn |
| Đổi vai trò Khách trên Bảng (Sub-tab Khách) | ✅ Chỉ `EDITOR`/`VIEWER` | ✅ Chỉ `EDITOR`/`VIEWER` | ❌ 403 & Ẩn | ❌ 403 & Ẩn |
| Nâng cấp Khách -> Thành viên WS / Xóa Khách khỏi WS | ✅ | ✅ | ❌ 403 & Ẩn | ❌ 403 & Ẩn |
| Tab **Lịch sử hoạt động Workspace** (`GET /workspaces/:id/activities`) | ✅ Mọi bảng + WS | ✅ Mọi bảng + WS | ✅ Chỉ bảng mình được đọc (ẩn email) | ❌ **403** & Ẩn |
| Tab **Cài đặt** — Sửa tên/mô tả Workspace (`PATCH /workspaces/:id`) | ✅ | ✅ | ❌ Chỉ xem (disabled) | ❌ 403 & Ẩn |
| Chuyển quyền sở hữu / Xóa Workspace (`transfer`, `DELETE`) | ✅ | ❌ 403 & Ẩn | ❌ 403 & Ẩn | ❌ 403 & Ẩn |
| Rời khỏi Workspace (`POST /workspaces/:id/leave`) | ⚠️ Phải chuyển Owner trước | ✅ | ✅ | ❌ 403 & Ẩn |
| Global Search (`GET /search`) | ✅ WS + mọi Board (gồm PRIVATE) + Card | ✅ WS + mọi Board (gồm PRIVATE) + Card | ✅ WS + Board được phép (không PRIVATE lạ) | ⚠️ **Chỉ Board & Card trong `board_members`** (không WS, không bảng PUBLIC lạ, không bảng archived) |

---

### 1.3. Ma trận Quyền Cấp Board (Toàn diện 6 Cấp)

| Nhóm | Tính năng / Endpoint / UI | WS Owner / WS Admin / Board Admin | WS Member Editor | Guest Editor | WS Member Viewer | Guest Viewer | Public Non-member |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Cơ bản** | Xem Board, Lists, Cards, Kanban/Table/Calendar/Schedule | ✅ | ✅ | ✅ (ẩn email) | ✅ (ẩn email) | ✅ (ẩn email) | ✅ (ẩn email, ẩn `owner_id`) |
| | Tạo / Sửa / Kéo thả / Xóa Lists & Cards, Checklists, Labels, Attachments | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| | Phân công thẻ (`/assignable-members`, `assignees/toggle`) | ✅ | ✅ | ✅ (ẩn email) | ❌ | ❌ | ❌ |
| | Sửa giá trị Trường tùy chỉnh (Custom Field Values) trên thẻ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| | Liên kết thẻ (`card-relations`: tạo/xóa, tìm thẻ ứng viên) | ✅ (cả WS) | ✅ (bảng được đọc trong WS) | ✅ (**chỉ bảng Guest tham gia**) | ❌ (chỉ xem liên kết bảng mình đọc được) | ❌ (chỉ xem liên kết bảng mình đọc được) | ❌ (chỉ xem liên kết bảng PUBLIC) |
| | Gắn sao yêu thích Bảng (`POST /boards/:id/favorite`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| **Bình luận** | Xem bình luận thẻ (`GET /cards/:id/comments`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| | Tạo / Sửa / Xóa bình luận của mình (`comments`) | ✅ | ✅ | ✅ (`@mention` chỉ trong Board) | ✅ | ✅ (`@mention` chỉ trong Board) | ❌ **Ẩn & 403** |
| | Xóa bình luận của người khác | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Lịch sử** | **Lịch sử hoạt động Bảng** (`GET /boards/:id/activities` + Nút/Drawer) | ✅ Đầy đủ | ✅ Đầy đủ | ❌ **Ẩn & 403** | ✅ Đã lọc log quản trị nhạy cảm | ❌ **Ẩn & 403** | ❌ **Ẩn & 403** |
| | **Hoạt động của Thẻ** (`GET /cards/:id/activities` + Tab Hoạt động) | ✅ | ✅ | ❌ **Ẩn & 403** | ✅ | ❌ **Ẩn & 403** | ❌ **Ẩn & 403** |
| **Thống kê** | **Thống kê Bảng** (`GET /analytics/boards/:id` + Nút/View Thống kê) | ✅ Đầy đủ (gồm Workload + Email) | ✅ Đầy đủ (gồm Workload + Email) | ❌ **Ẩn & 403** | ✅ Tổng quan (ẩn Workload/AI/Excel) | ❌ **Ẩn & 403** | ❌ **Ẩn & 403** |
| | **AI Insights & Xuất Excel Thống kê** (`POST /analytics/boards/:id/ai-insights`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| **AI Tools** | **AI Copilot / Risk Scan / Daily Standup** (`POST /ai/boards/*`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| | **AI Phân rã thẻ** (`POST /ai/cards/:id/breakdown`, `apply-breakdown`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| **Dữ liệu** | **Xuất dữ liệu Bảng** (`GET /boards/:id/export` + `ExportBoardModal`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| | **Nhập dữ liệu vào Bảng** (`POST /boards/:id/import-data` + `ImportBoardModal`) | ✅ | ✅ | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| | **Nhân bản Bảng** (`POST /boards/:id/copy`) | ✅ | ✅ | ❌ | ✅ (tạo vào WS mình) | ❌ | ❌ |
| | **Lưu thành Mẫu (Template)** (`POST /templates/from-board/:id`) | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Thành viên & Chia sẻ** | Mở `ShareBoardModal` / Nút **"Chia sẻ"** / `GET /boards/:id/members` | ✅ Quản trị | ✅ Chỉ mời (`EDITOR`) | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| | Mời thành viên mới qua Email / Thêm thành viên WS (`invites`, `members`) | ✅ (chọn role; không gán `ADMIN` cho người ngoài WS) | ✅ (role cố định `EDITOR`) | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| | Đổi role / Xóa thành viên / Duyệt Editor Request / Xem & Thu hồi lời mời | ✅ (không nâng Guest lên `ADMIN`) | ❌ | ❌ | ❌ | ❌ | ❌ |
| | **LivePresenceBar** (danh sách người đang online) | ✅ + Link Chia sẻ | ✅ + Link Chia sẻ | ✅ (**Ẩn link Chia sẻ**) | ✅ (Ẩn link Chia sẻ) | ❌ **Ẩn** | ❌ **Ẩn** |
| | **Board Filter — Lọc theo Thành viên** | ✅ Đầy đủ | ✅ Đầy đủ | ✅ (đã ẩn email) | ✅ (ẩn *Chỉ định cho tôi*) | ✅ (ẩn *Chỉ định cho tôi*) | ❌ Ẩn section Thành viên |
| **Nâng quyền** | Tự nhận quyền Editor (`claim-editor`, khi `AUTO_WORKSPACE`) | N/A | N/A | N/A | ✅ | ❌ | ❌ |
| | Gửi yêu cầu quyền Editor (`request-editor` + Viewer Bar) | N/A | N/A | N/A | ✅ | ✅ | ❌ **Ẩn & 403** |
| **Tự động hóa** | Cấu hình Automation (`POST/PATCH/DELETE`, `logs`, `AutomationModal`) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | Chạy **Board Button / Card Button** (`POST /automations/:id/run`) | ✅ | ✅ (chỉ button `is_enabled`) | ❌ **Ẩn & 403** | ❌ | ❌ | ❌ |
| **Quản trị Bảng** | Đổi tên/mô tả, Hình nền/Icon, Visibility, Editor Join Mode, Custom Fields Schema | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | Lưu trữ / Khôi phục / Xóa vĩnh viễn Bảng | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | Rời khỏi Bảng (`POST /boards/:id/leave`) | ✅ (trừ Admin cuối) | ✅ | ✅ | ✅ (nếu là board_member) | ✅ | ❌ |

> **Lưu ý khi Bảng đang Lưu trữ (`is_archived === true`):** Mọi thao tác chỉnh sửa (`canEdit`, `canManageBoardSettings`, `canComment`, `canUseAi`, `canImportExport`, `canRunAutomations`, `canToggleFavorite`) đều bị khóa với tất cả các cấp; chỉ `WS Owner / WS Admin / Board Admin` thấy nút **Khôi phục Bảng** và **Xóa vĩnh viễn**.

---

## 2. Danh sách Toàn bộ 25 Lỗi / Lỗ hổng Đang Tồn tại trong Codebase

### Nhóm A: Lịch sử Hoạt động (Board, Card, Workspace, My Activities)

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **1** | `backend/src/modules/activities/activities.service.ts` (L253-304, L366) | `verifyBoardActivityAccess()` chỉ chặn `isPublicNonMember` (`!isBoardMember && !isWorkspaceMember`). **Guest Editor & Guest Viewer** đều có `isBoardMember = true` nên gọi được `GET /boards/:id/activities`. Tệ hơn, **Guest Editor** có `canEdit = true` nên **không bị lọc `isSensitiveBoardAdminActivity()`**, xem trọn log mời email, đổi vai trò, automation, lưu trữ bảng! | Chặn hoàn toàn `isGuest` và `isPublicNonMember` (ném `403 Forbidden`). Chỉ thành viên chính thức Workspace (`isWorkspaceMember`) có quyền đọc bảng mới được xem `GET /boards/:id/activities`. |
| **2** | `frontend/app/boards/[boardId]/page.tsx` (L368-376, L3062-3074, L3938) | Nút **"Lịch sử hoạt động Bảng"** chỉ check `{!isPublicNonMember}` (L3062), không check `!isGuest`. Drawer `isBoardActivityOpen` (L3938) cũng thiếu guard `!isGuest`. `hasAnyBoardMenuAction` (L369) dùng `!isPublicNonMember` nên Guest Viewer vẫn thấy menu rỗng/sai. | Dùng `canViewBoardActivity(boardPermCtx)` (`!isGuest && !isPublicNonMember`). Ẩn nút & chặn mở drawer cho cả Guest Editor, Guest Viewer, Public Non-member. |
| **3** | `backend/src/modules/activities/activities.service.ts` (L153-200) & `backend/src/common/board-access.ts` (L4-13) | `getCardActivities()` chỉ gọi `assertBoardRead()`, cho phép **cả Guest Editor, Guest Viewer và Public Non-member** đọc toàn bộ lịch sử hoạt động của Thẻ. Ngoài ra `assertBoardRead` (L11) chặn nhầm **`WS ADMIN`** đọc bảng `PRIVATE` nếu chưa có trong `board_members`! | Sửa `assertBoardRead` cho phép `WS ADMIN`/`OWNER` đọc bảng `PRIVATE`. Trong `getCardActivities()`, chặn hoàn toàn `isGuest` và `isPublicNonMember` (`403 Forbidden`). |
| **4** | `frontend/components/modals/CardDetailModal.tsx` (L1212, L1266, L1288, L4806-4815, L5175) | Luôn gọi `GET /cards/:id/activities` và luôn hiển thị tab **"Hoạt động"** cho cả Guest và Public Non-member. | Truyền `canViewActivities` (`!isGuest && !isPublicNonMember`). Khi `false`: ẩn tab "Hoạt động", không gọi API `fetchCardActivities` ở mọi hook/handler. |
| **5** | `backend/src/modules/activities/activities.service.ts` (L385-449) | `getWorkspaceActivities()` chỉ kiểm tra `if (!member)` (L405), **không chặn `member.role === 'GUEST'`**. Nếu user có dòng `GUEST` trong `workspace_members`, họ đọc được cả log `workspace:${workspaceId}` (email mời, đổi role) và query L436 trả cả `user.email`. | Chặn `member.role === 'GUEST'` (`403 Forbidden`). Loại bỏ `email` khỏi `user` khi trả về cho `WS MEMBER` thường (hoặc bỏ luôn `email` khỏi activity logs vì UI không dùng). |
| **6** | `backend/src/modules/activities/activities.service.ts` (L455-484) | `getMyActivities()` trả về và enrich metadata (`card_title`, `board_name`, `workspace.name`) mới nhất kể cả cho các board/workspace mà user đã bị xóa quyền truy cập. | Lọc/kiểm tra quyền truy cập hiện tại khi enrich `getMyActivities`: không trả metadata nhạy cảm hoặc chỉ giữ các hoạt động thuộc board/workspace user còn quyền xem (hoặc đánh dấu không còn quyền truy cập). |

### Nhóm B: Thống kê Bảng & AI Tools

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **7** | `backend/src/modules/analytics/analytics.service.ts` (L136-201, L418-421, L589-600) | `verifyBoardAccess()` cho phép `isBoardMember` (gồm cả Guest Viewer & Guest Editor) đọc `GET /analytics/boards/:id`, và cho phép **Guest Editor** (`canEdit = true`) chạy `POST /analytics/boards/:id/ai-insights` + xem Workload hiệu suất từng nhân sự nội bộ! | Chặn hoàn toàn `isGuest` (cả Guest Editor & Guest Viewer) ở `verifyBoardAccess` -> ném `403 Forbidden` cho cả `getBoardAnalytics` và `getBoardAiInsights`. Với `WS Member Viewer` (`!canEdit`), trả `assignees: []` trong `urgentCards` để nhất quán với việc ẩn `members`. |
| **8** | `frontend/app/boards/[boardId]/page.tsx` (L2855, L3495) & `frontend/components/board/views/BoardAnalyticsView.tsx` (L277, L731) | Nút **"Thống kê"** và `activeView === 'analytics'` chỉ check `!isPublicNonMember`, **không check `!isGuest`**. Guest Editor còn thấy nút "AI Insights" và "Xuất Excel". | Dùng `canViewBoardAnalytics(boardPermCtx)` (`!isGuest && !isPublicNonMember`). Ẩn nút & view Thống kê cho Khách; defense-in-depth trong `BoardAnalyticsView` nếu `isGuest === true`. |
| **9** | `backend/src/modules/ai/ai.service.ts` (L140-216, L401-460, L532, L808) | `verifyBoardAccess()` cho phép **Guest Editor** gọi tất cả 5 API AI: `daily-standup`, `scan-risks`, `chat`, `breakdown`, `apply-breakdown`. Nguy hiểm nhất: `daily-standup` (L438-459) **truy vấn 25 `activity_logs` nội bộ của board và nạp vào prompt trả thẳng cho Khách** (Data Leak qua AI)! | Trong `verifyBoardAccess()` của `AiService`: chặn hoàn toàn `isGuest` (`403 Forbidden: "Tính năng AI chỉ dành cho Thành viên chính thức của Không gian làm việc"`). |
| **10** | `frontend/app/boards/[boardId]/page.tsx` (L2917, L3762, L4159, L4176, L4190) & `frontend/components/modals/CardDetailModal.tsx` (L2963, L5238) | Toàn bộ menu AI trên header, nút nổi **AI Copilot**, modal **Daily Standup**, **Risk Scanner**, và nút **"AI Phân rã"** trong thẻ chỉ check `canEditBoard` / `canEdit`, chưa check `!isGuest`. | Dùng `canUseAiTools(boardPermCtx)` (`!isArchived && !isGuest && canEdit`). Ẩn toàn bộ UI AI cho Khách, Viewer và Public Non-member. |

### Nhóm C: Import / Export & Automations

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **11** | `backend/src/modules/import-export/import-export.service.ts` (L76-133, L168-185, L873-878) | `exportBoard()` và `importIntoExistingBoard()` chỉ check `canEdit`, cho phép **Guest Editor** tải xuất toàn bộ dữ liệu bảng (Data Exfiltration) hoặc nhập hàng loạt thẻ vào bảng. | Chặn hoàn toàn `isGuest` ở cả `exportBoard()` và `importIntoExistingBoard()` (`403 Forbidden`). |
| **12** | `frontend/app/boards/[boardId]/page.tsx` (L3150-3174, L3567-3590) & `frontend/components/modals/ImportBoardModal.tsx` (L655-696) | Nút **"Nhập dữ liệu"** và **"Xuất dữ liệu"** chỉ check `canEditBoard` -> Guest Editor mở được `ImportBoardModal` rồi bị lỗi 403 ngay lúc validate file! Ngoài ra `ImportBoardModal` luôn hiện option *"Tạo Bảng mới"*. | Dùng `canImportExportBoard(boardPermCtx)` (`!isArchived && !isGuest && canEdit`) để ẩn nút & không mount 2 modal cho Guest. Thêm prop `canCreateBoard` cho `ImportBoardModal`. |
| **13** | `backend/src/modules/automations/automations.service.ts` (L145-261, L466-496) & `page.tsx` (L1224, L2987) & `CardDetailModal.tsx` (L1189, L3046) | 1) `verifyBoardAccess` cho phép **Guest Editor** đọc toàn bộ rules (`findAllByBoard`), đọc `getExecutionLogs`, và chạy `executeAutomation`.<br>2) `getExecutionLogs` chỉ check `requireEdit` -> cả `WS Member Editor` cũng đọc được execution logs.<br>3) `executeAutomation` không kiểm tra loại `BOARD_BUTTON`/`CARD_BUTTON` và trạng thái `is_enabled` -> Editor có thể trigger thủ công rule ẩn hoặc đang tắt. | 1) Chặn `isGuest` ở mọi endpoint của `AutomationsService` (`403`).<br>2) Yêu cầu `requireAdmin = true` cho `getExecutionLogs`.<br>3) Với non-admin (`WS Member Editor`): `findAllByBoard` chỉ trả `BOARD_BUTTON`/`CARD_BUTTON` có `is_enabled === true`; `executeAutomation` chỉ cho chạy `BOARD_BUTTON`/`CARD_BUTTON` đang `is_enabled === true`.<br>4) Frontend ẩn Board/Card Buttons & không fetch automations khi `isGuest`. |

### Nhóm D: Chia sẻ Bảng, Quyền Mời, Guest-Admin, Editor Request, Favorite & Live Presence

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **14** | `backend/src/modules/boards/boards.service.ts` (L426, L485-511, L916-951, L986, L1308) & `frontend/lib/permissions.ts` (L71-82) & `page.tsx` (L1694-1740) | `canInviteMembers` cho phép **Guest Editor** tự do mời bất kỳ người ngoài nào vào bảng qua email (`POST /boards/:id/invites`), gọi `GET /boards/:id/members`, mở `ShareBoardModal`, và thấy link *"Chia sẻ Bảng →"* trong `LivePresenceBar`! Ngoài ra realtime handler ở `page.tsx` L1700/1718/1736 tự set `canInviteMembers: true` mà không check `!isGuestRef.current`. | Sửa `canInviteMembers = !isGuest && (isWorkspaceAdmin || currentUserBoardRole === 'ADMIN' || currentUserBoardRole === 'EDITOR')`. Chặn `isGuest` ở `getBoardMembers`, `addBoardMember`, `inviteMember`. Sửa nhánh sanitize `members` (L485-511) dựa trên `!canEdit \|\| isPublicNonMember` để Guest Editor vẫn có danh sách (strip email) dùng cho Filter/Assign nhưng không mở được ShareModal. |
| **15** | `backend/src/modules/boards/boards.service.ts` (L1075-1174, L1308-1378), `ShareBoardModal.tsx` (L1053, L1119), `workspaces/[workspaceId]/page.tsx` (L1166) | Cho phép nâng/mời **Khách (`isGuest`)** thành vai trò `Board ADMIN`, gây mâu thuẫn phân quyền nghiêm trọng (`page.tsx` L269 loại trừ `ADMIN` khỏi `isGuest`, còn L3189 lại check `canDelete && !isGuest`). | Chặn gán/mời role `ADMIN` cho người ngoài Workspace ở Backend (`updateBoardMemberRole`, `inviteMember` -> `400 BadRequest`). Loại bỏ lựa chọn `ADMIN` cho Khách trên UI `ShareBoardModal` và `workspaces/[workspaceId]/page.tsx`. Sửa `page.tsx` L267 dùng trực tiếp `board?.isGuest`. |
| **16** | `backend/src/modules/boards/boards.service.ts` (L1795-1910) & `frontend/app/boards/[boardId]/page.tsx` (L3250-3314) | **`Public Non-member`** (người lạ hoàn toàn vào link bảng `PUBLIC`) vẫn thấy nút **"Yêu cầu quyền Biên tập viên"** và gọi thành công `POST /boards/:id/request-editor`, spam thông báo tới toàn bộ Admin/Owner và ghi vào `activity_logs` Workspace! | Chặn `board.isPublicNonMember` ở Backend `requestEditor()` (`403 Forbidden`). Ở Frontend `page.tsx`, ẩn nút "Yêu cầu quyền Biên tập viên" với `isPublicNonMember` (chỉ hiện banner chế độ xem công khai). |
| **17** | `backend/src/modules/boards/boards.service.ts` (L641-656) & `frontend/app/boards/[boardId]/page.tsx` (L2675) | `toggleFavorite` cập nhật cột `boards.is_favorite` chung của toàn Workspace -> **Guest Editor** gắn/bỏ sao làm thay đổi danh sách yêu thích của cả công ty! | Chặn `board.isGuest` ở Backend `toggleFavorite()` (`403`). Ẩn nút ngôi sao trên header với `isGuest` (`canToggleBoardFavorite`). |
| **18** | `frontend/app/boards/[boardId]/page.tsx` (L3023-3029) & `CardDetailModal.tsx` (L3200, L5038) | **Guest Viewer** vẫn thấy `LivePresenceBar` (lộ tên, avatar và trạng thái online nội bộ mâu thuẫn với việc ẩn `board.members`). `Public Non-member` và `Guest Viewer` vẫn thấy chấm xanh online trên thẻ/comment. | Ẩn `LivePresenceBar` với `Guest Viewer` và `Public Non-member` (`canViewLivePresence = !isPublicNonMember && (!isGuest \|\| canEdit)`). Với `Guest Editor`: hiển thị `LivePresenceBar` nhưng **không có `onOpenShareModal`**. Ẩn chấm xanh online trong `CardDetailModal` khi `!canViewLivePresence`. |

### Nhóm E: Trang Workspace, Archived Boards & Global Search

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **19** | `backend/src/modules/workspaces/workspaces.service.ts` (L114, L167-180, L183-294) | `findById()` cho phép **Guest** truy cập thẳng `/workspaces/:id` và **lộ `owner.email`** (L192). `findAllForUser()` cũng trả `owner.email` cho Guest (L114). | Chặn `GUEST` ở `findById()` (`403 Forbidden`). Trong `findAllForUser()`, strip `owner.email` (và ẩn `owner`) khi `currentUserRole === 'GUEST'`. |
| **20** | `frontend/app/workspaces/[workspaceId]/page.tsx` (L733-739, L783-851, L1316-1408) & `ArchivedBoardsModal.tsx` (L130-152) & `boards.service.ts` (L263) | 1) Khi Guest mở URL `/workspaces/:id`, UI hiển thị đủ cả 4 tab (`Bảng`, `Thành viên & Khách`, `Cài đặt`, `Lịch sử hoạt động`), nút `Bảng đã lưu trữ`, và nút `Rời Workspace` (bấm đều lỗi 403).<br>2) `ArchivedBoardsModal` hiển thị nút **"Khôi phục"** và **"Xóa vĩnh viễn"** cho cả `WS MEMBER` thường (dù không phải Board Admin/WS Admin -> bấm lỗi 403). | 1) Chặn Guest ở Backend `findById` & `findArchivedInWorkspace`; ở Frontend hiển thị màn hình thân thiện hướng về Dashboard và ẩn 3 tab nội bộ (defense-in-depth).<br>2) `boards.service.ts` trả `canDelete`/`canRestore` cho từng bảng lưu trữ; `ArchivedBoardsModal` chỉ hiện nút Khôi phục/Xóa khi `isWorkspaceAdmin \|\| b.canDelete`. |
| **21** | `backend/src/modules/search/search.service.ts` (L40-137) | 1) Thiếu `adminWsIds` -> **`WS ADMIN`** không tìm thấy bảng `PRIVATE` của workspace mình nếu không ở trong `board_members`.<br>2) `GUEST` tìm thấy **tất cả các bảng `PUBLIC` khác (và thẻ bên trong)** thuộc Workspace mà họ không được mời (L108, L132)!<br>3) Không lọc `is_archived === true` nên trả cả bảng/thẻ đã lưu trữ. | 1) Bổ sung `adminWsIds` (`ADMIN`/`OWNER`) cho phép tìm bảng `PRIVATE`.<br>2) Với Workspace mà user chỉ là `GUEST`: chỉ cho phép tìm các bảng thuộc `myBoardIdSet`.<br>3) Lọc loại bỏ bảng `is_archived === true` khỏi Global Search. |

### Nhóm F: Cards, Comments, Card Relations & Board Views

| # | File & Dòng code | Hiện trạng sai | Hành vi đúng mong muốn |
|---|---|---|---|
| **22** | `backend/src/modules/cards/cards.service.ts` (L345-533, L741-885) | `cards.service.ts` `update()` (L416) trả về `checklist_items.user.email` mà **không strip email cho `Guest Editor`**. | Áp dụng `stripCardUserEmails` trong `update()` khi `access.isGuest && !access.canManageBoard` (nhất quán với `findById()`). |
| **23** | `backend/src/modules/comments/comments.service.ts` (L190-218, L372-433) & `CardDetailModal.tsx` (L5067) & `permissions.ts` (L98-103) | 1) `handleMentionNotifications()` cho phép **Guest** `@mention` spam toàn bộ thành viên nội bộ Workspace & Owner dù không ở trong bảng!<br>2) `deleteComment()` bỏ qua `verifyCardAccess` nếu `isAuthor === true` -> cựu thành viên bị xóa khỏi board vẫn xóa được comment cũ.<br>3) `CardDetailModal` chưa hiện nút xóa bình luận của người khác cho `canManageBoard`. | 1) Nếu tác giả comment là `isGuest`, chỉ gửi mention cho thành viên trong `board_members` (không query `workspace_members` / `owner`).<br>2) Ở `deleteComment()`, khi `isAuthor` vẫn bắt buộc gọi `verifyCardAccess(existing.card_id, userId, true, true)`.<br>3) `CardDetailModal`: cho phép `canManageBoard && !isArchived` xóa bình luận của người khác; đồng bộ `canComment()` trong `permissions.ts`. |
| **24** | `backend/src/modules/card-relations/card-relations.service.ts` (L131-187, L478-548) | 1) `searchCandidateCards()` dùng `requireEdit = false` -> **Public Non-member & Viewer** quét được thẻ ứng viên!<br>2) Guest không có dòng `workspace_members` bị nhận diện `isWsGuest = false` (L536) -> quét được thẻ ở các bảng `PUBLIC` khác trong Workspace (L546)!<br>3) `getCardRelations()` không kiểm tra quyền đọc board của `related_card` -> lộ tiêu đề/assignees/tên bảng Private khác (Cross-board leak)! | 1) `searchCandidateCards()` yêu cầu `requireEdit = true`; nhận diện `isGuest = !isWsOwnerOrAdmin && !isWsRegularMember` và chỉ tìm thẻ trong `memberBoardIds`.<br>2) `getCardRelations()` lọc kiểm tra quyền đọc `related_card.list.board_id` trước khi trả về. |
| **25** | `frontend/components/board/BoardFilterModal.tsx` (L652-730) & `BoardCalendarView.tsx` (L413) & `MyActivityModal.tsx` / `my-activities/page.tsx` | 1) `BoardFilterModal` hiện *"Các thẻ đã chỉ định cho tôi"* cho Viewer/Public Non-member và hiện section Thành viên cho Public Non-member.<br>2) `BoardCalendarView` hiện *"Thiết lập ngày →"* cho Viewer.<br>3) `MyActivityModal`/`my-activities` click vào log `workspace:` với Guest bị điều hướng vào `/workspaces/:id` (403). | 1) Ẩn `assigned_to_me` khi `!canEdit`; ẩn section Thành viên khi `isPublicNonMember`.<br>2) Đổi text thành *"Xem chi tiết →"* khi `!canEdit`.<br>3) Xử lý an toàn điều hướng từ `MyActivityModal`/`my-activities`. |

---

## 3. Giao diện Kết nối (Shared Contracts)

### 3.1. Backend Common Helper (`backend/src/common/board-access.ts`)
Giữ nguyên 100% chữ ký `assertBoardRead` và `assertBoardWritable` để không phá vỡ bất kỳ module nào đang gọi, đồng thời bổ sung hàm mới `resolveBoardAccessContext`:

```ts
export interface BoardAccessContext {
  board: {
    id: string;
    name?: string;
    description?: string | null;
    workspace_id: string | null;
    visibility: 'PRIVATE' | 'WORKSPACE' | 'PUBLIC' | string;
    is_archived?: boolean;
    workspace?: { owner_id?: string } | null;
  };
  isWorkspaceOwner: boolean;
  isWorkspaceAdmin: boolean;
  isWorkspaceMember: boolean; // true nếu OWNER | ADMIN | MEMBER (không phải GUEST)
  isBoardMember: boolean;
  isGuest: boolean;           // true nếu !isWorkspaceOwner && !isWorkspaceAdmin && !isWorkspaceMember
  isPublicNonMember: boolean; // true nếu !isBoardMember && !isWorkspaceMember
  boardRole: 'ADMIN' | 'EDITOR' | 'VIEWER';
  canRead: boolean;
  canEdit: boolean;
  canManageBoard: boolean;
}

export async function resolveBoardAccessContext(
  db: SupabaseService,
  boardId: string,
  userId: string,
): Promise<BoardAccessContext>;
```

### 3.2. API Response Contracts Cập nhật

1. **`GET /boards/:boardId`** (`boards.service.ts` — `findById`):
   - `canInviteMembers`: `boolean` — **MỚI: luôn `false` nếu `isGuest === true`**.
   - `isGuest`: `boolean` — Nguồn chân lý duy nhất: `!isWorkspaceOwner && !isWorkspaceAdmin && (!wsMember || wsMember.role === 'GUEST')`.
   - `members`:
     - `WS Owner / WS Admin / Board Admin / WS Member Editor`: danh sách đầy đủ (kèm `isWorkspaceMember`, `isGuest`, `email`).
     - `Guest Editor`: danh sách thành viên **đã strip `email`** (để dùng cho Filter/Assign), nhưng `canInviteMembers = false` & `canManageMembers = false`.
     - `WS Member Viewer / Guest Viewer / Public Non-member`: `[]`.
   - `lists`: Strip toàn bộ `user.email` với mọi role trừ `WS Owner / WS Admin / Board Admin / WS Member Editor`.

2. **`GET /workspaces/:workspaceId/boards/archived`** (`boards.service.ts` — `findAllInWorkspace`):
   - Trả thêm trên mỗi item board:
     ```ts
     canRestore: boolean; // isWsAdmin || userBoardRole === 'ADMIN'
     canDelete: boolean;  // isWsAdmin || userBoardRole === 'ADMIN'
     ```
   - Trả `403 Forbidden` nếu user là `GUEST`.

3. **`GET /workspaces/:workspaceId`** (`workspaces.service.ts` — `findById`):
   - Trả `403 Forbidden` nếu user chỉ là `GUEST` (không có trong `workspace_members` hoặc `role === 'GUEST'`).

4. **Mã lỗi HTTP thống nhất cho mọi hành động vượt quyền:**
   - `403 Forbidden` với thông báo tiếng Việt rõ ràng cho mọi truy cập trái phép của `Guest` / `Viewer` / `Public Non-member`.
   - `400 Bad Request` khi cố gán/mời vai trò `ADMIN` bảng cho Khách ngoài Workspace.

### 3.3. Frontend Shared Permissions Contract (`frontend/lib/permissions.ts`)

```ts
export interface BoardPermissionContext {
  boardRole?: BoardRole | null;
  workspaceRole?: WorkspaceRole | null;
  isWorkspaceOwner?: boolean;
  isWorkspaceAdmin?: boolean;
  isWorkspaceMember?: boolean;
  isBoardMember?: boolean;
  isGuest?: boolean;
  isPublicNonMember?: boolean;
  canEdit?: boolean;
  canManageBoard?: boolean;
  canManageMembers?: boolean;
  canInviteMembers?: boolean;
  canDelete?: boolean;
  canChangeVisibility?: boolean;
  canComment?: boolean;
  canClaimEditor?: boolean;
  isArchived?: boolean;
  editor_join_mode?: EditorJoinMode;
}

// Các helper mới xuất ra từ frontend/lib/permissions.ts:
export function canViewBoardActivity(ctx?: BoardPermissionContext | null): boolean;
export function canViewCardActivity(ctx?: BoardPermissionContext | null): boolean;
export function canViewBoardAnalytics(ctx?: BoardPermissionContext | null): boolean;
export function canUseAiTools(ctx?: BoardPermissionContext | null): boolean;
export function canImportExportBoard(ctx?: BoardPermissionContext | null): boolean;
export function canRunBoardAutomations(ctx?: BoardPermissionContext | null): boolean;
export function canToggleBoardFavorite(ctx?: BoardPermissionContext | null): boolean;
export function canViewLivePresence(ctx?: BoardPermissionContext | null): boolean;
```

### 3.4. Component Props Contracts
- `CardDetailModalProps`: `canViewActivities?: boolean`, `canUseAi?: boolean`, `canRunAutomations?: boolean`, `isPublicNonMember?: boolean`, `showOnlinePresence?: boolean`.
- `BoardAnalyticsViewProps`: `isGuest?: boolean`.
- `BoardFilterModalProps`: `canEdit?: boolean`, `isPublicNonMember?: boolean`.
- `ImportBoardModalProps`: `canCreateBoard?: boolean`.
- `ArchivedBoardsModalProps`: `isWorkspaceAdmin?: boolean`.

---

## 4. Danh sách 4 Workstreams Chạy Song song (ZERO File Overlap)

### Workstream 1 (WS1) — Backend: Access Helper, Activities, Analytics, AI, Import/Export & Automations
- **Allowed Files:**
  - `backend/src/common/board-access.ts`
  - `backend/src/modules/activities/activities.service.ts`
  - `backend/src/modules/analytics/analytics.service.ts`
  - `backend/src/modules/ai/ai.service.ts`
  - `backend/src/modules/import-export/import-export.service.ts`
  - `backend/src/modules/automations/automations.service.ts`

### Workstream 2 (WS2) — Backend: Workspaces, Boards, Cards, Comments, Card Relations & Search
- **Allowed Files:**
  - `backend/src/modules/workspaces/workspaces.service.ts`
  - `backend/src/modules/boards/boards.service.ts`
  - `backend/src/modules/search/search.service.ts`
  - `backend/src/modules/cards/cards.service.ts`
  - `backend/src/modules/comments/comments.service.ts`
  - `backend/src/modules/card-relations/card-relations.service.ts`

### Workstream 3 (WS3) — Frontend: Core Permissions, Board Page, Board Modals & Board Views
- **Allowed Files:**
  - `frontend/lib/permissions.ts`
  - `frontend/app/boards/[boardId]/page.tsx`
  - `frontend/components/modals/ShareBoardModal.tsx`
  - `frontend/components/modals/CardDetailModal.tsx`
  - `frontend/components/board/views/BoardAnalyticsView.tsx`
  - `frontend/components/board/LivePresenceBar.tsx`
  - `frontend/components/board/BoardFilterModal.tsx`
  - `frontend/components/modals/ImportBoardModal.tsx`
  - `frontend/components/board/views/BoardCalendarView.tsx`

### Workstream 4 (WS4) — Frontend: Workspace Page, Archived Boards Modal, Global Search & My Activities
- **Allowed Files:**
  - `frontend/app/workspaces/[workspaceId]/page.tsx`
  - `frontend/components/modals/ArchivedBoardsModal.tsx`
  - `frontend/components/modals/GlobalSearchModal.tsx`
  - `frontend/components/modals/MyActivityModal.tsx`
  - `frontend/app/my-activities/page.tsx`

---

## 5. Kịch bản Kiểm thử & Checklist Nghiệm thu cho QA Auditor

### 5.1. Ma trận Kiểm thử API (22 Endpoints × 6 Vai trò)
| STT | Endpoint | WS Owner / Admin / Board Admin | WS Member Editor | Guest Editor | WS Member Viewer | Guest Viewer | Public Non-member |
|---|---|---|---|---|---|---|---|
| 1 | `GET /boards/:id/activities` | `200` (full) | `200` (full) | **`403`** | `200` (lọc log admin) | **`403`** | **`403`** |
| 2 | `GET /cards/:id/activities` | `200` | `200` | **`403`** | `200` | **`403`** | **`403`** |
| 3 | `GET /workspaces/:id/activities` | `200` | `200` (ẩn email) | **`403`** | `200` (ẩn email) | **`403`** | **`403`** |
| 4 | `GET /analytics/boards/:id` | `200` (có members) | `200` (có members) | **`403`** | `200` (`members: []`) | **`403`** | **`403`** |
| 5 | `POST /analytics/boards/:id/ai-insights` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 6 | `POST /ai/boards/:id/daily-standup` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 7 | `POST /ai/boards/:id/scan-risks` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 8 | `POST /ai/boards/:id/chat` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 9 | `POST /ai/cards/:id/breakdown` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 10 | `GET /boards/:id/export` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 11 | `POST /boards/:id/import-data` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 12 | `GET /boards/:id/members` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 13 | `POST /boards/:id/invites` | `200/201` | `200/201` (`EDITOR`) | **`403`** | **`403`** | **`403`** | **`403`** |
| 14 | `POST /boards/:id/favorite` | `200` | `200` | **`403`** | **`403`** | **`403`** | **`403`** |
| 15 | `POST /boards/:id/request-editor` | `400` | `400` | `400` | `200/201` | `200/201` | **`403`** |
| 16 | `GET /boards/:id/automations` | `200` (all) | `200` (chỉ button bật) | **`403`** | **`403`** | **`403`** | **`403`** |
| 17 | `GET /boards/:id/automations/logs` | `200` | **`403`** | **`403`** | **`403`** | **`403`** | **`403`** |
| 18 | `POST /automations/:id/run` (rule ẩn/tắt) | `200` | **`403`** | **`403`** | **`403`** | **`403`** | **`403`** |
| 19 | `GET /workspaces/:id` | `200` | `200` | **`403`** | `200` | **`403`** | **`403`** |
| 20 | `GET /workspaces/:id/boards/archived` | `200` | `200` | **`403`** | `200` | **`403`** | **`403`** |
| 21 | `GET /cards/:id/relations/search-candidates` | `200` | `200` | `200` (chỉ board tham gia) | **`403`** | **`403`** | **`403`** |
| 22 | `PATCH /boards/:id/members/:guestId` (`role: ADMIN`) | **`400`** | **`403`** | **`403`** | **`403`** | **`403`** | **`403`** |

### 5.2. Checklist Nghiệm thu UI & Edge Cases
1. **Guest Editor trên Board**: Ẩn Thống kê, AI, AI Copilot, Chia sẻ, Board Buttons, Ngôi sao yêu thích, Lịch sử Bảng, Tab Hoạt động Thẻ, AI Phân rã, Card Buttons, Import/Export, Nhân bản, Lưu Mẫu, Automation, Custom Fields; `LivePresenceBar` không có link Chia sẻ; 0 request 403 bắn ngầm.
2. **Guest Viewer trên Board**: Thấy banner Chế độ xem + nút Yêu cầu quyền Biên tập viên; ẩn `LivePresenceBar`, Thống kê, Lịch sử Bảng/Thẻ, Chia sẻ, AI, Import/Export; `@mention` chỉ trong phạm vi `board_members`.
3. **Public Non-member trên Board `PUBLIC`**: Chỉ đọc tối giản; ẩn nút Yêu cầu quyền Biên tập viên, form bình luận, tab Hoạt động, `LivePresenceBar`, Thống kê, section Thành viên trong Filter.
4. **WS Member Viewer trên Board `WORKSPACE`**: Xem được Thống kê tổng quan (ẩn Workload/AI/Excel), Lịch sử hoạt động Bảng (đã lọc log quản trị) & Thẻ, `LivePresenceBar` (ẩn link Chia sẻ), tự nhận Editor nếu `AUTO_WORKSPACE`.
5. **WS Admin trên Board `PRIVATE`**: Đọc được Board, `GET /cards/:id/activities`, tìm thấy trong Global Search.
6. **Guest vào `/workspaces/[id]` & Global Search**: Bị chặn `403` với giao diện thân thiện về Dashboard; Global Search không trả bảng `PUBLIC` lạ hay bảng `archived`.
7. **Cross-Board Card Relations & Former Member**: Không lộ thẻ bảng `PRIVATE` khác qua `getCardRelations`; cựu thành viên bị xóa không xóa được comment cũ.
8. **Board Admin xóa bình luận người khác**: Hiện icon xóa trên bình luận của thành viên khác khi `canManageBoard && !isArchived`.

# 美食評鑑活動｜Firebase 會員與報名後端設計

活動頁：`event.html`（2027 年 1 月 1 日星期五美食評鑑活動報名）
前端部署：Vercel（GitHub `main` 自動部署）
後端：Firebase Authentication + Cloud Firestore + Cloud Functions

> 目前時間、地點、名額先用預設值（14:00–17:00、公館商圈、30 人、免費），
> 確認後改 `event.html` 的活動資訊與 Firestore 的活動文件即可。

## 1. 角色與權限

| 角色 | 說明 | 可看公開活動 | 可報名 | 可看會員內容 | 可管理 |
| --- | --- | --- | --- | --- | --- |
| 訪客 guest | 未登入 | ✅ | ❌（需先登入） | ❌ | ❌ |
| 會員 member | 註冊帳號即成為會員，`tier: free` | ✅ | ✅ | ✅ 一般會員內容 | ❌ |
| 進階會員 premium | `tier: premium`（未來付費／邀請制） | ✅ | ✅ | ✅ 含進階內容 | ❌ |
| 管理員 admin | `role: admin` | ✅ | ✅ | ✅ | ✅ 活動、名單、內容、會員等級 |

會員內容不寫在 HTML 裡，而是存在 Firestore `memberContents`，
前端登入後才查詢；Security Rules 會再次驗證身分，所以就算有人改前端程式碼也拿不到。

## 2. Firebase 服務分工

- **Authentication**：Google 登入、Email／密碼註冊登入。密碼由 Firebase 管理，不進資料庫。
- **Cloud Firestore**：會員資料、活動、報名名單、會員專區內容。
- **Cloud Functions（asia-east1）**：需要「不能被前端竄改」的邏輯：
  - `registerForEvent`：交易（transaction）檢查名額，寫入正取／候補，避免超額與重複報名。
  - `cancelRegistration`：取消報名並自動遞補候補第一位。
  - `setUserRole`：只有管理員能調整會員角色／等級，同步更新 Custom Claims。
  - `checkIn`：活動當天管理員核銷報到。
  - 使用者建立時自動建立 `users/{uid}` 會員資料並設定 claims。
- **Custom Claims**：`{ role, tier, member }` 寫進登入 token，Security Rules 直接判斷，不必每次查資料庫。

> Cloud Functions 需要 Firebase Blaze 方案（有免費額度，一般活動用量通常在額度內）。
> 若只想用免費 Spark 方案，可先只啟用 Auth + Firestore + Rules，
> 報名改為前端直接寫入並由管理員人工確認名額，之後再升級 Functions。

## 3. 資料模型（Firestore）

### `users/{uid}` 會員資料
```json
{
  "displayName": "李念恩",
  "email": "user@example.com",
  "photoURL": "",
  "role": "member",
  "tier": "free",
  "membershipStatus": "active",
  "createdAt": "<serverTimestamp>",
  "updatedAt": "<serverTimestamp>",
  "lastLoginAt": "<serverTimestamp>"
}
```
會員只能改自己的 `displayName`、`photoURL`；`role`、`tier`、`membershipStatus` 只有管理員／Functions 能改。

### `events/{eventId}` 活動（本次 eventId：`food-tasting-2027-01-01`）
```json
{
  "title": "公館商圈美食評鑑活動",
  "description": "跟著探勘團隊走訪公館私房店，現場試吃、評分與交流。",
  "startsAt": "2027-01-01T14:00:00+08:00",
  "endsAt": "2027-01-01T17:00:00+08:00",
  "location": "公館商圈（集合點於會員專區公布）",
  "capacity": 30,
  "registeredCount": 0,
  "waitlistCount": 0,
  "status": "published",
  "visibility": "public",
  "createdAt": "<serverTimestamp>",
  "updatedAt": "<serverTimestamp>"
}
```

### `events/{eventId}/registrations/{uid}` 報名（文件 ID = 會員 uid，天然防重複）
```json
{
  "uid": "<uid>",
  "displayName": "李念恩",
  "email": "user@example.com",
  "phone": "09xx-xxx-xxx",
  "guests": 0,
  "dietary": "不吃牛",
  "notes": "",
  "status": "confirmed",
  "registeredAt": "<serverTimestamp>",
  "updatedAt": "<serverTimestamp>"
}
```
`status`：`confirmed` 正取／`waitlist` 候補／`cancelled` 已取消／`checked_in` 已報到。
報名文件只能由 Cloud Functions 寫入，前端只能讀自己的那一筆。

### `memberContents/{contentId}` 會員專區內容
```json
{
  "title": "活動集合點與私房評鑑名單",
  "body": "集合點：公館捷運站 1 號出口……（只有會員看得到）",
  "category": "announcement",
  "minTier": "free",
  "published": true,
  "sortOrder": 1,
  "createdAt": "<serverTimestamp>",
  "updatedAt": "<serverTimestamp>"
}
```
`minTier: "premium"` 的內容只有進階會員與管理員能讀。

## 4. 主要流程

1. 訪客瀏覽 `event.html` 公開資訊；會員專區顯示鎖定預覽。
2. 點「登入／註冊」→ Google 或 Email 註冊 → 自動建立會員資料（member／free）。
3. 登入後填報名表 → 前端呼叫 `registerForEvent` → Functions 以交易檢查名額：
   - 未額滿：`confirmed`，`registeredCount + 1`
   - 已額滿：`waitlist`，`waitlistCount + 1`
   - 已報名過：回傳既有狀態，不重複扣名額
4. 「我的報名」顯示正取／候補狀態，可取消；取消後自動遞補候補。
5. 會員專區登入後載入 `memberContents`（集合點、評鑑名單、會員優惠等）。
6. 活動當天管理員用 `checkIn` 核銷，狀態改為 `checked_in`。

## 5. 安全設計

- `firestore.rules` 預設全部拒絕，再逐一開放最小權限。
- 報名、名額計數、角色調整只走 Cloud Functions（Admin SDK），前端無寫入權。
- 會員內容在 Rules 層驗證 `membershipStatus == active` 與 tier，不是只靠前端隱藏。
- 電話等個資只存在報名文件，本人與管理員可讀；公開頁面不顯示名單。
- Firebase Web `apiKey` 是公開識別碼、不是密碼，可以放在前端；真正防線是 Rules + Auth。
- 管理員帳號不要共用；第一位管理員用 Firebase Console／Admin SDK 手動設定 claims。

## 6. 上線步驟（需要你的 Firebase 專案）

1. 到 [Firebase Console](https://console.firebase.google.com/) 建立專案（或用既有專案）。
2. 新增 Web App，複製 `firebaseConfig`，貼到 repo 的 `firebase-config.js`。
3. Authentication → 啟用 **Google** 與 **Email/Password**；
   設定 → Authorized domains 加入 `gongguan-food-map-six.vercel.app` 與 `localhost`。
4. Firestore Database → 建立資料庫（Production mode，地區選 `asia-east1`）。
5. 安裝 Firebase CLI 後在 repo 根目錄執行：
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase use <你的專案ID>
   firebase deploy --only firestore:rules,firestore:indexes
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
6. 在 Firestore 建立活動文件 `events/food-tasting-2027-01-01`（欄位如上），
   以及至少一筆 `memberContents` 會員內容。
7. 把你的帳號設為管理員（Admin SDK 或請我協助寫一次性 script 設定 claims），
   之後就能在頁面或 Console 管理會員等級與內容。

## 7. 之後可擴充

- 付費進階會員：金流 webhook → Functions 更新 `tier: premium`。
- 報到 QR Code：報名成功產生隨機碼，現場掃碼呼叫 `checkIn`。
- Email 通知：報名成功／候補遞補時寄信（Functions + 寄信服務）。
- 評鑑投票：`events/{eventId}/votes/{uid}`，只有 `checked_in` 會員能投票。
- 管理後台頁：名單匯出 CSV、內容編輯、名額調整。

## 目前採用：Spark 免費方案模式（2026-12-18 決定）

不升級 Blaze、不部署 Cloud Functions。報名/取消改由前端 Firestore
transaction 寫入，`firestore.rules` 嚴格驗證：文件 ID 必須等於本人 uid、
email 必須與登入帳號一致、欄位長度與同行人數範圍、狀態只能是
confirmed/waitlist（取消只能改為 cancelled 且其餘欄位不變），並以
`getAfter()` 比對同一交易中活動名額計數的變化必須與報名人數完全吻合，
防止竄改名額。候補遞補由管理員在主控台手動調整狀態與計數。
`functions/` 程式保留，未來升級 Blaze 後可切回後端交易模式。

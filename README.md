# 校園周邊美食探勘－公館商圈私房地圖

Vibe Coding 期末網站：以單頁式應用（SPA）整理台北公館商圈的校園周邊美食，協助學生依餐期、預算與店家特性快速決定「今天吃什麼？」。

## 功能

1. **導覽列（Navbar）**：品牌標誌、搜尋列、推薦榜／地圖／轉盤快速錨點、收藏夾計數。
2. **視覺看板（Hero Section）**：醒目標題、副標與「今天吃什麼？」互動 CTA。
3. **多維度即時過濾列（Filter Toolbar）**
   - 餐期：早午餐／正餐便當／下午茶甜點／宵夜
   - 預算：銅板小吃 <100／平價飽足 100–200／聚餐犒賞 200+
   - 特性標籤：冷氣開放／有插座／附免費湯飲／適合多人聚會
4. **探店美食卡片流（Food Card Grid）**：19 家公館店家卡片，支援網格與列表排列、收藏與步行導航。
5. **吃什麼轉盤（Interactive Wheel）**：依目前篩選結果抽籤，解決選擇障礙。
6. **地圖模式（Map Preview）**：商圈地圖標記點與店家清單同步對照。
7. **頁尾（Footer）**：探勘團隊簡介、社群短影音連結、推薦私房店表單入口。

## 使用方式

直接開啟 `index.html` 即可瀏覽；部署於 Vercel 的版本可透過公開網址存取。店家預算為概估區間，實際價格以現場為準；收藏僅保留於本次瀏覽。

## 美食評鑑活動與會員系統

- 活動報名頁：`event.html`（2027 年 1 月 1 日美食評鑑活動，含會員登入／註冊、報名、候補遞補、會員專區）
- 後端設計：Firebase Authentication + Cloud Firestore（Spark 免費方案；報名以 Firestore transaction 寫入，`firestore.rules` 驗證身分、欄位與名額計數），詳見 [`BACKEND.md`](BACKEND.md)。`functions/` 為未來升級 Blaze 時可部署的 Cloud Functions 版本，目前未啟用。
- 相關檔案：`firebase-config.js`（填入自己的 Firebase 設定）、`firestore.rules`、`firestore.indexes.json`、`functions/`

## 部署

- 線上網站：https://gongguan-food-map-six.vercel.app
- GitHub：https://github.com/lmn9598/gongguan-food-map（公開 repo，方便老師與同學查看原始碼）
- Vercel：已連結 GitHub repo，push 到 `main` 分支會自動重新部署；靜態網站以 `index.html` 為入口，無需建置指令。

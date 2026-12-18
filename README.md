# 聚餐統計小站

和朋友統計聚餐日期／時段、想吃的菜、人均預算上限（取中位數），即時排出符合預算的方案（含一成服務費）。價格參考台中金錢豹 1F 舞廳／2F KTV。

## 使用方式
1. 開啟網址，會自動產生房間代碼（網址 `#` 後面）；把整個網址傳給朋友。
2. 每人填暱稱 → 先勾「不行」的時間 → 樓層與預算 → 菜單。
3. 頁面每 3 秒自動更新結果。

## 本機測試
```
python -m http.server 8731
```
開 `http://localhost:8731/index.html#任意代碼`。`config.js` 未填時資料只存在該瀏覽器（本機模式）。

## 上線（Supabase）
1. 建 Supabase 專案，在 SQL Editor 執行 `schema.sql`（執行前先給維護者確認）。
2. 把 Project URL 與 anon key 填入 `config.js`（anon key 設計上可公開，**不可**放 service_role key）。
3. GitHub Pages 發佈。

## 已知限制
- 沒有登入：知道連結的人都能改任何暱稱的資料，請只分享給朋友。
- 價格為整理自官網（2020）與自備文件，實際以現場為準；1F 包廂分級為估算。
- 菜單由 `tools/build_menu.py` 從文字檔產生 `menu-data.js`，勿手改。

## 測試
`python C:/Projects/_scripts/run_tests.py <此資料夾>`

# 花商投資教室 2.0

商業經營科彈性課程的「歷史模擬券商」。學生回到真實的歷史年代，用當地貨幣、當年真實存在（但改了名字）的 20 檔商品，在只看得到當時資訊的條件下投資 8 回合，劇本結束翻牌揭曉真名與真實結局，隔週在課堂上覆盤。

- 設計文件：[花商投資教室2.0_架構計畫書.md](花商投資教室2.0_架構計畫書.md)
- 遊戲：`game/`（純 HTML／CSS／JavaScript，無框架、無建置工具）
- 測試：`cd game && node --test test/engine.test.mjs test/packs.test.mjs`

## 劇本資料不在這個 repo

劇本資料包（價格、真名、新聞標籤）含有遊戲的答案，刻意不放進公開 repo（見 `.gitignore`）。本機以 `python -X utf8 data/tools/sync_packs.py` 把驗證通過的資料包複製到 `game/packs/` 後，起 `python -m http.server` 即可遊玩。

士鈞老師設計

# 待辦

只放還沒做完的事，依優先順序。做完的移到 `changelog/`。

這個 repo 是公開的：真實姓名、ID、密碼、試算表網址不寫進來。

## 現在：設計定案

- [ ] 萬事屋阿泰：看本機預覽，挑介面（`node test/serve.cjs`，打開 http://localhost:4173）
- [ ] 用實際的手機看一次，包括日期欄（畫面上的日期是疊在瀏覽器的日期欄上，只在電腦的 Chrome 測過）

## 接著：上線（設計定案後）

- [ ] 萬事屋阿泰：用專用帳號把試算表建立副本，在副本裡把大辦公室那一列拖到最上面、改好助教的 ID
- [ ] 萬事屋阿泰：在副本部署 `apps-script/Code.gs`（步驟在 [README](../README.md)），把 `/exec` 網址交給 session
- [ ] 把網址填進 `index.html` 的 `API`，連正式試算表測一輪：能不能連、速度、同時存檔
- [ ] 建公開 repo `nccuxperiment/xlab-platform`、push、開 GitHub Pages
- [ ] 助教：填每個工讀生的 ID 和應排總時數，按「複製登入資料」貼給本人
- [ ] 用實際的手機，工讀生和助教介面各走一輪

## 留給 HQ

- [ ] 專案改名 `xlab-platform`（原名 `xlab-shift`，2026-12-29 定）：本機資料夾、HQ `.gitignore`、`CLAUDE.md` 的衛星清單、`2_Projects/context.md`、Planner 專案資料夾一起改

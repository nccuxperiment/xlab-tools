# X實驗學院 多功能平台 - 排班系統

工讀生自己排班、時數自動算，助教一眼看到哪天誰在哪個辦公室。網頁放在 GitHub Pages，資料存在一份 Google 試算表。

```
瀏覽器（index.html） → Apps Script（試算表附的程式） → Google 試算表
```

| 檔案 | 是什麼 |
|---|---|
| `shift/index.html` | 整個網頁，沒有套件，不用建置 |
| `shift/apps-script/Code.gs` | 試算表端的程式：比對 ID 和密碼、檢查規則、讀寫資料 |
| `shift/test/` | 用假資料測規則、測網頁操作、在本機預覽 |
| `docs/` | [部署](docs/deployment.md)、[待辦](docs/todos.md)、[更新紀錄](docs/CHANGELOG.md) |

這個 repo 放 X實驗學院的各種線上工具，一個工具一個資料夾，目前只有排班系統（`shift/`）。

現況：網頁已經接上試算表，可以登入；還沒發給工讀生，設計還在調整。

## 部署

一律照 [docs/deployment.md](docs/deployment.md) 做，不用別的方法。

- 網頁：push 到 `main` 就會更新。排班系統在 https://nccuxperiment.github.io/xlab-tools/shift/
- 試算表端：`Code.gs` 要手動貼進 Apps Script，部署成「新版本」。push 不會更新它。

## 本機預覽與測試

```bash
node shift/test/serve.cjs                 # http://localhost:4173，ID 用 an01 或 ta01，密碼 test-pw
node --test shift/test/rules.test.cjs     # 排班規則
npm install --prefix shift/test           # 第一次才要：下面的操作檢查要用 playwright-core
node --test shift/test/ui.test.cjs        # 網頁操作，約 10 秒，電腦要有 Google Chrome
```

操作檢查會自己開看不見的 Chrome，用手機、平板、電腦三種寬度，把工讀生和助教的操作各走一遍，共 159 項。

## 規則

- 工讀生看得到所有人的班，只能改自己的；時數只看得到自己的。助教看得到、也能改全部。
- 每個人的 ID、密碼、姓名、應排總時數由助教在「人員與設定」填。密碼是隨機亂碼：程式每次讀試算表時，替還沒有密碼的人產生一組。助教按「複製登入資料」，把網址、ID、密碼貼給本人。
- 請假的班留在班表上，不算時數。加時數由助教送，要寫原因。
- 鎖住的月份工讀生不能改。
- 以上都在 `Code.gs` 檢查，網頁上的檢查只是讓人早點看到提示。
- 登入時先顯示上次讀到的班表，同時重新讀一次試算表，有變動就自動換上。存檔前的檢查一律讀當下的試算表。

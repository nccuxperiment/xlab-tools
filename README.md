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
| `docs/` | [待辦](docs/todos.md)、[更新紀錄](docs/CHANGELOG.md) |

這個 repo 放 X實驗學院的各種線上工具，一個工具一個資料夾，目前只有排班系統（`shift/`）。

現況：網頁已經在 GitHub Pages 上，還沒接上試算表，所以還不能登入；設計還在調整。

## 部署

### 一、試算表端（要用試算表擁有者的 Google 帳號）

1. 打開試算表，選單「擴充功能」→「Apps Script」。
2. 刪掉編輯器裡原本的內容，貼上 `shift/apps-script/Code.gs` 全部內容，按存檔。
3. 右上角「部署」→「新增部署作業」，類型選「網頁應用程式」。
4. 「執行身分」選「我」；「誰可以存取」選「所有人」（不是「所有已登入 Google 帳戶的使用者」）。
5. 按「部署」並授權。出現「Google 尚未驗證這個應用程式」時，按「進階」→「前往（專案名稱）」→「允許」：這是自己寫的程式，所以沒有經過 Google 驗證。
6. 複製「網頁應用程式」的網址（`https://script.google.com/macros/s/…/exec`），填進 `shift/index.html` 的 `const API = '';`。
7. 用瀏覽器打開這個網址一次，看到 `xlab-tools is running.` 就是通了，「人員」分頁的「密碼」欄也會填好每個人的密碼。

之後改了 `Code.gs`：貼上新內容 →「部署」→「管理部署作業」→ 鉛筆 → 版本選「新版本」→「部署」。網址不會變。選成「新增部署作業」的話網址會換掉。

### 二、網頁端

GitHub repo 的 Settings → Pages → Source 選「Deploy from a branch」，branch 選 `main`、資料夾 `/ (root)`。排班系統的網址是 `https://nccuxperiment.github.io/xlab-tools/shift/`。

## 本機預覽與測試

```bash
node shift/test/serve.cjs                 # http://localhost:4173，ID 用 an01 或 ta01，密碼 test-pw
node --test shift/test/rules.test.cjs     # 排班規則
npm install --prefix shift/test           # 第一次才要：下面的操作檢查要用 playwright-core
node --test shift/test/ui.test.cjs        # 網頁操作，約 10 秒，電腦要有 Google Chrome
```

操作檢查會自己開看不見的 Chrome，用手機、平板、電腦三種寬度，把工讀生和助教的操作各走一遍，共 135 項。

## 規則

- 工讀生看得到所有人的班，只能改自己的；時數只看得到自己的。助教看得到、也能改全部。
- 每個人的 ID、密碼、姓名、應排總時數由助教在「人員與設定」填。密碼是隨機亂碼：程式每次讀試算表時，替還沒有密碼的人產生一組。助教按「複製登入資料」，把網址、ID、密碼貼給本人。
- 請假的班留在班表上，不算時數。加時數由助教送，要寫原因。
- 鎖住的月份工讀生不能改。
- 以上都在 `Code.gs` 檢查，網頁上的檢查只是讓人早點看到提示。

# 部署

所有工具都照這份做。一個工具有兩個部分，分開部署：

| 部分 | 檔案 | 放在哪裡 | 怎麼更新 |
|---|---|---|---|
| 網頁 | `<工具>/index.html` | GitHub Pages | push 到 `main`，自動更新 |
| 試算表端 | `<工具>/apps-script/Code.gs` | 試算表附的 Apps Script | 手動貼上，部署成「新版本」 |

**push 不會更新 `Code.gs`。** 兩個都改了，先部署試算表端，再 push 網頁。

| 工具 | 網址 |
|---|---|
| 排班系統 | https://nccuxperiment.github.io/xlab-tools/shift/ |

根目錄 `/xlab-tools/` 沒有首頁，網址要帶工具的資料夾。

## 更新網頁

1. 跑測試，兩個都要過：

   ```bash
   node --test shift/test/rules.test.cjs
   node --test shift/test/ui.test.cjs
   ```

2. 確認要推的內容沒有真實姓名、ID、密碼、試算表網址。這個 repo 是公開的，推上去就收不回來。`/exec` 網址可以公開，網頁本來就要用它。
3. commit，然後 `git push`。
4. 看發布狀態，等到出現 `built`，而且 commit 是剛推的那個：

   ```bash
   gh api repos/nccuxperiment/xlab-tools/pages/builds/latest --jq '.status, .commit'
   ```

5. 確認線上的檔案跟 repo 一樣，沒有輸出就是一樣：

   ```bash
   curl -s https://nccuxperiment.github.io/xlab-tools/shift/ | cmp - shift/index.html
   ```

瀏覽器最多會記住舊頁面 10 分鐘，看到舊的就重新整理。

## 更新試算表端

用試算表擁有者的 Google 帳號做。

1. 跑規則測試：`node --test shift/test/rules.test.cjs`。
2. 打開試算表，選「擴充功能」→「Apps Script」，把內容全部換成新的 `Code.gs`，存檔。
3. 「部署」→「管理部署作業」→ 鉛筆 → 版本選「新版本」→「部署」。不要選「新增部署作業」：網址會換掉。已經選了的話，把新網址填進 `index.html` 的 `const API`，push 之後確認網站能登入，再到「管理部署作業」把舊的那個封存；舊網址沒封存，跑的還是舊程式。
4. 用瀏覽器打開 `/exec` 網址，看到 `xlab-tools is running.` 就是通了。
5. 打開網站登入兩次，確認資料出得來，第二次比第一次快。第一次要讀整份試算表；之後六小時內用記住的內容。

## 第一次部署試算表端

每份試算表只做一次。帳號要是一般的成年人帳號：生日填錯、被 Google 當成兒童帳號的話，打不開 Apps Script。

1. 試算表放在專用帳號的雲端硬碟，**不放在多人共用的資料夾，也不分享給工讀生**：每個人的密碼都寫在「人員」分頁。時區設成台北（「檔案」→「設定」）。
2. 用擁有者的帳號打開試算表，選「擴充功能」→「Apps Script」。
3. 刪掉編輯器裡原本的內容，貼上 `Code.gs` 全部內容，存檔。
4. 右上角「部署」→「新增部署作業」，類型選「網頁應用程式」。
5. 「執行身分」選「我」；「誰可以存取」選「所有人」。選成「只有我自己」或「所有已登入 Google 帳戶的使用者」，網站會連不上。選錯了照「更新試算表端」第 3 步改，網址不變。這不會公開試算表：要有 ID 和密碼才拿得到資料。
6. 按「部署」並授權。如果出現「Google 尚未驗證這個應用程式」（不一定會出現），按「進階」→「前往（專案名稱）」→「允許」：這是自己寫的程式，所以沒有經過 Google 驗證。授權範圍應該只有這一份試算表；如果寫的是所有試算表，先不要允許，檢查 `Code.gs` 開頭的 `@OnlyCurrentDoc` 還在不在。
7. 複製「網頁應用程式」的網址（`https://script.google.com/macros/s/…/exec`），填進 `index.html` 的 `const API = '';`。
8. 用瀏覽器打開這個網址一次，看到 `xlab-tools is running.` 就是通了，「人員」分頁的「密碼」欄也會填好每個人的密碼。
9. 照「更新網頁」把網頁推上去。

## 退回上一版

- 網頁：`git revert <commit>`，再 push。
- 試算表端：「部署」→「管理部署作業」→ 鉛筆 → 版本選上一個 →「部署」。編輯器裡的內容不會跟著退回，要自己貼回舊的 `Code.gs`。

## 加新工具

- 開一個新資料夾，網頁放 `<工具>/index.html`。push 之後網址就是 `https://nccuxperiment.github.io/xlab-tools/<工具>/`，GitHub Pages 不用再設定。
- 有試算表端的，程式放 `<工具>/apps-script/Code.gs`，開頭加 `@OnlyCurrentDoc`。
- 在上面的網址表加一列。

GitHub Pages 的設定：repo 的 Settings → Pages → Source「Deploy from a branch」，branch `main`、資料夾 `/ (root)`。2026-12-30 設好，不用再動。

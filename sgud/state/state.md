# 狀態

本檔記載當前已開發功能之最新狀態(現況,不寫過程);藍圖見 `sgud/rule/rulebook.md`.

## 版本與發布

- `package.json` 之 version 1.0.24(發布由使用者之流程);其後之改動見下〈最近一輪〉與帳本〈破壞性變更紀錄〉.依賴 `w-dwdata-source ^1.0.28`、`wsemi ^1.9.135`.
- 建置:`toolg/gDistRollup.mjs` 產 `dist/w-dwdata-cftc.umd.js`(UMD;外部模組 path、fs、zlib、crypto;w-dwdata-source 與 wsemi 併入包內);改了 `src`、升底層或 wsemi 後由發布流程重建.`npm pack` 之包於乾淨目錄安裝後,UMD 與 `src/WDwdataCftc.mjs` 之匯出與 `getRelease` 相同、以兩者對本機假伺服器之存讀一致,`test/tools/` 可深層取用(2026-12-04).

## 各功能

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 對外介面(六個函數) | 完成 | CF-API | `api-entrances` |
| 參數之檢測(經w-dwdata-source之opts;含資料根目錄之純空白與Windows不可用之名稱) | 完成 | CF-OPT | `api-entrances`、`api-download` A13 |
| 公布日之估算、美東時鐘 | 完成 | CF-REL、CF-CLK | `unit-release` |
| 曆法運算(星期、第n個星期幾、加減日、時區換算皆經wsemi) | 完成 | CF-DATE | `unit-release` L12~L19、`unit-datasets` D9、D15 |
| 列之解析、年單位之本體、市場之指定 | 完成 | CF-ROW、CF-BODY、CF-MKT | `unit-datasets` |
| 鉤子(年單位、merge、開放中之年與取得時刻、空回應、失敗之request) | 完成 | CF-ADP | `unit-adapter`、`api-save` V16~V19 |
| 補抓與失敗政策(G1、G2、G3、G13;含今年整年自來源消失)、回應之完整(H1) | 完成 | CF-UNIT、CF-H1 | `api-save` |
| 請求之內容與分類、下載與分頁 | 完成 | CF-REQ、CF-DL | `api-download` |
| 市場一覽(筆數達`limit`者只送一次、不停抓) | 完成 | CF-MKTS | `api-markets` |
| 同步 | 完成 | CF-SYNC | `api-save` V14、V23 |

- 測試:`npm test` 103 案(7 檔;2027-01-01,Node 26.15.1).eslint(`npx eslint --ext .mjs src test`) 0.連網核對:上次 `liveNetwork.mjs save --no-retry` 1/1(2026-12-03,首版之碼),其後未跑.

## 最近一輪:ds1788(2027-01-01)

- `readCot` 以 `rootName: 'fdData'` 交底層 `runRead`(CF-OPT、E13);訊息之名稱為 `fdData` 須底層 1.0.28 以上(現行下限).
- `etDayOf` 之型別判定保留而更正其理由(CF-CLK):`date2dayTZ` 現只多收 `Date`,不收數字字串.

## 前一輪:cf1794(2026-12-30)

外審 10 條之處置:改碼 3 條(`listMarkets` 達 `limit`、數值溢位、時刻之存在性),改文字 4 條(今年整年消失、`readCot` 之 `proxy`、控制字元之定義),另 3 條(同一資料夾之並行、`syncDone` 內 `run()`、只剩本體之年)底層 1.0.26 已修,補公開入口之測試.資料根目錄之純空白與 Windows 不可用名稱改為先行拒絕.底層 1.0.24 以後之影響逐項核對並反映於 README.過程見 `exp/experience.md`〈2026-12-30〉.

## 已知缺口與待辦

- 只收 TFF 兩個資料集;Legacy 與 Disaggregated 列為第二階段(使用端目前不需).
- 來源整年移除最早之年時,舊檔保留但不回報異常(帳本 CF-UNIT〈已知限制〉).
- 1.0.1 版寫下之表頭,其取得時刻為各年開始處理之時刻(非請求時刻);處理中恰跨過界線而寫下者不會自動確認,須 `refetchDays` 重取(機率極低).
- 連網核對之其他項目(download、markets、byName、paged、combined、rename)未實跑(對來源之請求數上限);下次連網核對時跑全部.
- `src/dates.mjs`之`maxDay`無任何引用(首版即未使用),未刪.

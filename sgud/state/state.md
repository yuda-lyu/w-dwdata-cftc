# 狀態

本檔記載當前已開發功能之最新狀態(現況,不寫過程);藍圖見 `sgud/rule/rulebook.md`.

## 版本與發布

- `package.json` 之 version 1.0.0(尚未發布;發布由使用者之流程).依賴 `w-dwdata-source ^1.0.1`、`wsemi ^1.9.94`(Level 5).
- 建置:`toolg/gDistRollup.mjs` 產 `dist/w-dwdata-cftc.umd.js`(UMD;外部模組 path、fs、zlib、crypto).`npm pack` 之包於乾淨目錄安裝後,UMD 與 `src/WDwdataCftc.mjs` 之匯出相同,`test/tools/` 可深層取用,以 UMD 對本機假伺服器存讀一致(2026-12-03).

## 各功能

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 對外介面(六個函數) | 完成 | CF-API | `api-entrances` |
| 參數之檢測(經w-dwdata-source之opts) | 完成 | CF-OPT | `api-entrances`、`api-download` A13 |
| 公布日之估算、美東時鐘 | 完成 | CF-REL、CF-CLK | `unit-release` |
| 列之解析、年單位之本體、市場之指定 | 完成 | CF-ROW、CF-BODY、CF-MKT | `unit-datasets` |
| 鉤子(年單位、merge、開放中之年、空回應) | 完成 | CF-ADP | `unit-adapter` |
| 補抓與失敗政策(G1、G2、G3、G13)、回應之完整(H1) | 完成 | CF-UNIT、CF-H1 | `api-save` |
| 請求之內容與分類、下載與分頁 | 完成 | CF-REQ、CF-DL | `api-download` |
| 市場一覽 | 完成 | CF-MKTS | `api-markets` |
| 同步 | 完成 | CF-SYNC | `api-save` V14 |

- 測試:`npm test` 77 案全綠(7 檔;平行與 `--no-parallel` 皆綠;發布包解開之目錄亦綠).變異 45 項全數殺死(清單見 `exp/experience.md`〈2026-12-03 變異〉).連網核對 `node test/tools/liveNetwork.mjs save --no-retry` 1/1 通過(4 個請求,2026-12-03).

## 已知缺口與待辦

- 只收 TFF 兩個資料集;Legacy 與 Disaggregated 列為第二階段(使用端目前不需).
- `opt.timeGrace` 經底層之執行參數讀取,使用者可設之上限約 24.8 日(預設 60 日不受限);已列對底層之回饋(`feedback/feedback.md`).
- 連網核對之其他項目(download、markets、byName、paged、combined、rename)本輪未實跑(對來源之請求數上限);下次連網核對時跑全部.

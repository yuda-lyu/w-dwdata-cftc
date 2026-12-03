# 狀態

本檔記載當前已開發功能之最新狀態(現況,不寫過程);藍圖見 `sgud/rule/rulebook.md`.

## 版本與發布

- 已發布 1.0.3;其後之改動(日期處理改用wsemi之`addDay`、`getMonthLastDay`,見帳本〈破壞性變更紀錄〉)尚未發布,`package.json` 之 version 未改(發布由使用者之流程).依賴 `w-dwdata-source ^1.0.3`、`wsemi ^1.9.97`.
- 建置:`toolg/gDistRollup.mjs` 產 `dist/w-dwdata-cftc.umd.js`(UMD;外部模組 path、fs、zlib、crypto;w-dwdata-source 與 wsemi 併入包內),已以最終碼重建.`npm pack` 之包於乾淨目錄安裝後,UMD 與 `src/WDwdataCftc.mjs` 之匯出相同,以 UMD 與 ESM 對本機假伺服器之存讀行為一致,`test/tools/` 可深層取用(2026-12-03).

## 各功能

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 對外介面(六個函數) | 完成 | CF-API | `api-entrances` |
| 參數之檢測(經w-dwdata-source之opts) | 完成 | CF-OPT | `api-entrances`、`api-download` A13 |
| 公布日之估算、美東時鐘 | 完成 | CF-REL、CF-CLK | `unit-release` |
| 曆法運算(加減日、月末日經wsemi) | 完成;星期類待wsemi之函數 | CF-DATE | `unit-release` L12~L16、`unit-datasets` D9 |
| 列之解析、年單位之本體、市場之指定 | 完成 | CF-ROW、CF-BODY、CF-MKT | `unit-datasets` |
| 鉤子(年單位、merge、開放中之年與取得時刻、空回應、失敗之request) | 完成 | CF-ADP | `unit-adapter`、`api-save` V16~V19 |
| 補抓與失敗政策(G1、G2、G3、G13)、回應之完整(H1) | 完成 | CF-UNIT、CF-H1 | `api-save` |
| 請求之內容與分類、下載與分頁 | 完成 | CF-REQ、CF-DL | `api-download` |
| 市場一覽 | 完成 | CF-MKTS | `api-markets` |
| 同步 | 完成 | CF-SYNC | `api-save` V14 |

- 測試:`npm test` 88 案全綠(7 檔;連跑 5 次、`unit-release` 單獨 20 次皆綠;2026-12-03).日期處理之變異 21 項全數殺死;首版與改用 1.0.2 之 61 項本輪未重跑(所涉之 `cotAdapter`、`datasets`、`query`、`opts`、`etClock`、`cot` 未改)(清單見 `exp/experience.md`).eslint 0.發布包安裝目錄之全套 88/88(w-dwdata-source 1.0.4).連網核對本輪未跑(上次 `liveNetwork.mjs save --no-retry` 1/1,2026-12-03,首版之碼).

## 已知缺口與待辦

- 只收 TFF 兩個資料集;Legacy 與 Disaggregated 列為第二階段(使用端目前不需).
- 來源整年移除最早之年、或今年整年自來源消失時,舊檔保留但不回報異常(帳本 CF-UNIT〈已知限制〉;後者待裁示是否處理).
- 1.0.1 版寫下之表頭,其取得時刻為各年開始處理之時刻(非請求時刻);處理中恰跨過界線而寫下者不會自動確認,須 `refetchDays` 重取(機率極低).
- 連網核對之其他項目(download、markets、byName、paged、combined、rename)未實跑(對來源之請求數上限);下次連網核對時跑全部.
- 星期類之計算(`weekday`、`nthWeekday`、`lastWeekday`之星期部分)與`toMs`、`fromMs`、美東時鐘仍自行實作;wsemi有星期類函數時改用(帳本CF-DATE;1986年以前之內部函數之已知差異見CF-REL).
- README稱Node.js 18以上,而相依之`wsemi`宣告`engines.node ^20.16.0 || >=22.3.0`;Node 18未驗,聲明是否更正待定.

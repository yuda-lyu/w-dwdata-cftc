# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-12-03 建立(Gitea #273 之審計與實作)

- **原型之骨架棄用,鉤子與解析沿用**:提案之原型(每年一個CSV、自寫請求與續抓)有G1(續抓只自最新年檔之末列,中間之年檔刪除或損壞補不回)與G3之決定性形(一列不合格使整頁`invalidResponse`、每輪必敗);依家族之裁示改建於w-dwdata-source,原型之`datasets.mjs`(欄位表、`rawToRow`、`parseMarket`)、`release.mjs`、夾具與大部分測試沿用.
- **逐列不合格不可歸`invalidResponse`**:底層對`invalidResponse`用盡即停抓同主機(冷卻預設10分鐘,行程內跨輪有效);CFTC之全部市場同一主機,決定性之壞列會使所有市場停抓.故頁之分類只驗形狀,逐列檢核在取得端,不合格只使該年`invalid`(不重試、不停抓),多年之查詢改逐年重取以歸屬到年.
- **H1之核對靠各年之列數**:Socrata之頁不足`$limit`即視為取完,伺服端若截斷則無從察覺;每輪先以`date_extract_y`分組取各年之列數(1個請求),回應之列數少於所示即不完整.同一查詢亦定出市場最早之年(不必寫早於上市之年之記號)與代號不存在(空陣列 → `marketNotFound`).
- **`timeGrace`之上限(w-dwdata-source 1.0.1;1.0.2已解除)**:底層之`readRun`以`use: 'timer'`讀`opt.timeGrace`,使用者可設之上限為2147483647(約24.8日);當時測試改用`refetchRecent`強制重取.1.0.2起以非負安全整數讀取,測試改為給100年之`timeGrace`使各年開放.
- **測試之日期無關**:單元與api測試不依今天之日期(`dayEnd`固定、開放中之年以`yearReleaseEndMs`動態算或以`refetchRecent`強制);例外為`api-save` V4之「今年回空為transient」以執行時之年合成資料.
- **對來源之請求數**:本輪對CFTC之請求共10個(探測6:各年列數、近期之列、不存在之代號、公布日程頁、歷史特別公告頁、網站政策頁;連網核對4),相鄰相隔3.5秒以上.`liveNetwork.mjs`印出實際之請求數,`--no-retry`供嚴格限量時用.
- **模擬來源之陷阱**:合成各年列數時,代號不存在者不可回`n: '0'`之年(分類器要求正整數,會判不合格並使底層停抓,連帶其後之案例全數`notRequested`);各案之前`resetGates()`,前一案之停抓冷卻才不延續.

## 2026-12-03 變異

鏡像根(`src`、`test`、`package.json`複製至`./tmp/<案>/mirror`),逐項植入、`--no-parallel`全套、還原並驗逐位元組相同;錨點不唯一即失敗;每項30秒逾時.第一輪45項殺39,存活6項之處置:M16(報告日超出請求)、M17(同一報告日兩列)、M28(pickRaw只取來源有給之鍵)、M31(各年列數為正整數)各補只有它抓得到之案;M27(本體不含未知之鍵)為正規形比對之重疊、M42(起日晚於今日之迄日調整)無可觀察之差異,兩者刪碼.第二輪43項全數殺死.其後依讀碼複審改`withRelease`(不再吞錯)並補案,第三輪加M46、M47共45項(結果見本節末).清單(檔:變異 → 殺死之案):

- `src/cotAdapter.mjs`:M01 拿掉列數少於所示之判定(V8);M02 有列數而無列者當空(P6);M03 不逐年重取(V5、A7);M04 不回marketNotFound(A5、V10);M05 不自市場最早之年(V2等);M06 至今年+1(V4、P5);M07 開放之界線`<`→`<=`(P3);M08 不加timeGrace(P3);M09 transient之界`>=`→`>`(V4、P4);M10 過去回空為closed(V4、P4);M11 不計changed(V7、V11);M12 同日保留舊值(V7、V11);M13 跨頁重複不略過(A6、V9);M14 不查idConflict(A7);M15 不查代號(V5);M16 不查報告日上界(A10);M17 不查同日兩列(V5b);M18 不併相鄰之年(V2、V9等10案);M19 記號之本體不驗(P4);M20 年鍵不限1986(P2);M21 rowsOf不裁切(A4等8案);M22 請求失敗只及首年(A12);M45 各年查詢不分組(A1).
- `src/datasets.mjs`:M23 不驗正規形(D12);M24 不驗年(D12);M25 報告日`<=`→`<`(D12);M26 不驗代號(D11、D12);M28 pickRaw補所有鍵(D11).
- `src/query.mjs`:M29 不驗每頁上限(A10);M30 不取Socrata錯誤代碼(A9);M31 列數可為0(P5);M32 市場一覽不驗截斷(M5).
- `src/opts.mjs`:M33 dataset非嚴格鍵(E5、E6);M34 saveCot不拒proxy(E5);M35 limit預設改1000(A13);M36 不驗迄日早於起日(E2);M37 like不生效(E5、M2).
- `src/etClock.mjs`:M38 日期依UTC(L11、P4);M39 不試夏令之時差(L11).
- `src/release.mjs`:M40 週二之假日亦順延(L4、L8);M41 最後一份報告不因假日提前(L10).
- `src/cot.mjs`:M43 存檔不讀dayStart(V11);M44 readCot不讀dayStart(V7、V11).
- `src/cotAdapter.mjs` withRelease:M46 週六亦估算(P7);M47 週五不估算(P7).

## 2026-12-03 改用w-dwdata-source 1.0.2

- **時間窗之開放判斷有永缺之洞**:只以「現在 < 界線」判開放者,界線內存過而其後未再執行,界線之後即略過,末幾週永缺;1.0.2之`isOpen`第三參數`stored.fetchedAt`可表達「取得於界線之前 ⇒ 仍開放」,界線之後多一次查詢即確認.一個查詢供數年時`obtain`須帶回請求時刻(`env.fetch`之`fetchedAt`),否則後處理之年以其開始時刻記表頭.
- **以注入之牆鐘測日期行為**:經底層`runSave`給`timers`(`now`讀可變之物件,其餘取`realTimers`),不必改公開介面、不依執行日期;假伺服器之route內改`now`即可重現「處理中跨過界線」.不要用`createFakeTimers`於此:請求逾時登記於假時鐘,推進時會誤觸.
- **`readCot`只剩本體**:1.0.2起拒絕(原略過);`unrepaired`只在本體無法解析時,只缺表頭而本體可解析者走`notInResponse`.
- **來源無資料而年份缺於各年列數**:模擬「壞檔而無資料可寫」須用**中間**之年(最早之年缺資料時不列為單位,案例會得`upToDate`而假紅/假綠).
- **`deepStrictEqual`與`undefined`鍵**:鉤子回傳帶`request: res.request`(可能為`undefined`)時,期望值亦須列出該鍵.
- 變異清單(本輪新增,餘沿用上節;M15改為整個條件、另立M15b):N01 isOpen不看取得時刻(P3、V16);N02 界線之`>=`改`>`(P3);N03 無法解析視為關閉(P3);N04 ok不帶fetchedAt(P6、V18);N05 empty不帶(P6);N06 取末頁時刻(P6);N07 listUnits.failed丟request(P5、V10);N08、N09、N13~N15 逐列不合丟request(P6、V5);N10 不驗noCount(P6、V8);N11 timeGrace預設0(E9、V17、V19);N16 isOpen只看取得時刻(P3);M15b 取得端不查名稱(A10).最終61/61.

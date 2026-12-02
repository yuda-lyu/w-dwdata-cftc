# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

本套件為美國商品期貨交易委員會(CFTC)「交易人持倉報告」(Commitments of Traders,COT)之下載、存檔、續抓與公布日估算:金融期貨(TFF)之機構分類持倉.建於家族共用底層`w-dwdata-source`(請求、重試、節制、停抓、單位存檔與補抓、同步、選項之讀取皆由底層負責;本套件只答鉤子與入口).需求出處:使用端(Gitea #273).

測試:`npm test`(只連本機假伺服器);單檔:`npx mocha --no-parallel test/<檔> --timeout 180000`(以套件根為工作目錄).連網之手動核對:`node test/tools/liveNetwork.mjs [項目...] [--no-retry]`(不在`npm test`內;印出實際之請求數).本套件無e2e,改動範圍 → e2e檔之對照:不適用.

## 軸

- **資料集**:`tff`(TFF - Futures Only,`gpe5-46if`)、`tffCombined`(TFF - Combined,`yw9f-hn96`).
- **入口**:`downloadCot`、`saveCot`、`syncCot`、`readCot`、`listMarkets`、`getRelease`.
- **市場之指定**:契約代碼(6個英數字或加號,不分大小寫;含`+`者)、市場名稱(只`downloadCot`).
- **單位(年)之既有狀態**:不存在、合格、只剩本體或表頭、本體損壞、雜湊或端點不符、記號(`unconfirmed`)、無法讀取(底層`readError`).
- **單位之開放**:已過開放期、開放中(今年;去年至其最後一份報告之估算公布時刻加`timeGrace`).
- **回應**:合格(空、一頁、滿頁、多頁、跨頁重複)、各年列數(空、合格、不合格)、HTTP(2xx、400、404、429、5xx)、連線中斷、形狀不合格、逐列不合格(缺必要欄、報告日超出請求或倒退、代號或名稱不符、同一報告日兩列、跨頁同識別內容不同)、列數少於各年之列數(不完整).

## 規則

### CF-API 對外介面(單一擁有者:`src/WDwdataCftc.mjs`、`src/cot.mjs`)

- 預設匯出`WDwdataCftc()`回傳`{ downloadCot, saveCot, syncCot, readCot, listMarkets, getRelease }`;簽章`downloadCot(market, dateStart, dateEnd, opt)`、`saveCot(name, code, opt)`、`syncCot(name, code, opt)`、`readCot(fdData, name, code, opt)`、`listMarkets(opt)`、`getRelease(date)`.
- `saveCot`回w-dwdata-source之結果物件;`readCot`為非同步(底層`runRead`);`downloadCot`、`listMarkets`失敗回`undefined`(不回部分結果).
- 存檔、讀取與同步只收契約代碼;下載另收市場名稱.
- 測試:`api-entrances` E1.

### CF-OPT 參數之檢測(單一擁有者:`src/opts.mjs`;讀取經w-dwdata-source之opts)

- dspec〈輸入參數之檢測機制〉:一般參數(`market`、`dateStart`、`name`、`code`、`readCot`之`fdData`)必給,無效即拒(K2);`dateEnd`為帶預設之位置參數(未給為取至最新,給了即檢);opt本身給了而非一般物件即拒(V4丙,`rejectOpt`);嚴格鍵給了而無效即拒、不改用預設:`opt.proxy`(給了即拒,§11第655行是否連網)、`opt.endpoint`(下載來源,第655行)、`opt.dataset`(資料口徑,第656行)、`opt.fdData`(寫入目標,第660行)、`opt.dayStart`/`opt.dayEnd`(資料範圍)、`opt.refetchDays`/`refetchRecent`/`recheckMissing`、`opt.like`(取哪些);執行參數無效改用預設(K3、V5;`opt.debug`時經`opt.funLog`或`console.warn`警告,不含值).每鍵只讀一次之快照(V11);訊息`invalid <名稱>: must ...`(V19)、不帶輸入值(V20);全部檢測先於任何連網、建夾、寫檔(V17);Promise之入口reject,`syncCot`(工廠)與`getRelease`同步拋(V16).
- 預設(來源所給):`timeRequestGap` 1000、`timeRequest` 60000、`timeGrace` 60日、不送User-Agent、`limit` 5000(100~50000)、`timeSyncInterval` 6小時.
- 測試:`api-entrances` E2~E8;`api-download` A13.

### CF-REL 公布日之估算(單一擁有者:`src/release.mjs`)

- 公布日 = 報告日當週之週五,該週**週三至週五**每有一個美國聯邦假日即順延一個營業日(週一、週二之假日不順延);公布時刻為美東15:30.聯邦假日表含六月節(2021起).某年最後一份報告為該年最後一個週二(遇假日為其前一日),其估算公布時刻供開放中之年之判斷.
- 依據:CFTC公布日程(2026-12-03讀取,52個公布日全數相符)、`:created_at`(220週中199週相符;其餘21週之成因見〈站點與判準〉).估算不含非預期之休館、停擺與補發.
- 測試:`unit-release` L1~L10.

### CF-CLK 美東時鐘(單一擁有者:`src/etClock.mjs`)

- 鉤子之`clock`:`dayOf(ms)`依`America/New_York`(含日光節約)、`midnightOf(day)`為該日00:00之時刻(轉換日之00:00取轉換前之時差).以`Intl`實作(wsemi之`genClockTZ`只取當下時刻、`timeTZ2day`只切字串,皆不等價).
- 測試:`unit-release` L11.

### CF-ROW 列之欄位與解析(單一擁有者:`src/datasets.mjs`)

- 來源90欄各對應恰一個回傳之鍵(74數值、16文字)加`:created_at`、`:updated_at`(共92欄);數值欄未給、空字串、無法轉者為`null`(不補值);文字欄去首尾空白,`market`逐字保留;必要欄`date`、`code`、`market`、`id`.讀取時另加`releaseDate`、`releaseAt`.
- 測試:`unit-datasets` D1~D10.

### CF-BODY 年單位之本體(單一擁有者:`src/datasets.mjs` pickRaw、serRaws、parseBody)

- 本體 = 該年各列之來源原值(只取`SOURCE_KEYS`中來源有給之鍵,依其次序;Socrata之`:id`、`:version`與未知之鍵不取)依報告日遞增之JSON(UTF-8);同內容同位元組.
- `parseBody`(鉤子`checkStored`):JSON陣列且至少一列、每列一般物件且`rawToRow`合格、報告日皆在該年且嚴格遞增、識別不重複、代號(或名稱)相符、且重組後與本體逐位元組相同(正規形;未知之鍵由此攔下).記號(`unconfirmed`)之本體為空.
- 測試:`unit-datasets` D11、D12;`unit-adapter` P1、P4.

### CF-MKT 市場之指定與資料夾(單一擁有者:`src/datasets.mjs` parseMarket、folderOfCode)

- 代號轉大寫;名稱須含` - `、至多200字元、無控制字元.資料夾名為代號之`+`換`_`(一對一).
- 測試:`unit-datasets` D13、D14;`api-save` V12.

### CF-ADP 鉤子(單一擁有者:`src/cotAdapter.mjs`)

- `source` `'cftc'`、`dir` `[<資料集之資料夾>, <代號之資料夾>]`(依名稱者`'byName'`,只供下載)、`datasets` `['cot']`、`clock` 美東、`fmt` `'json-rows'`、`commit` `'merge'`(鍵為報告日;同日新值為準計`changed`,舊日保留計`notInResponse`)、`classifyStatus`(400/404之Socrata錯誤代碼).
- `isUnitKey`:4位數之年且不早於1986;`isOpen`:`now < 該年最後一份報告之估算公布時刻 + timeGrace`;`classifyEmpty`:今年(美東)以後`transient`,過去`unconfirmed`;`isMissing`恆false.
- 以w-dwdata-source之`checkAdapterContract`驗契約.
- `rowsOf`之列帶公布日之估算:週一至週五依CF-REL,週六、週日為`null`;其他錯誤不吞(由底層以`can not convert rows`回報).
- 已知限制:`mergeBodies`以報告日為鍵;來源若改某列之報告日而識別不變,合併後同一識別兩列而過不了`checkStored`,底層記`mergeError`、保留舊檔(實測之識別含報告日,未見此情形;須使用者刪該年之兩檔後再存).
- 測試:`unit-adapter` P1~P7.

### CF-UNIT 年單位、補抓與失敗政策(G1、G2、G3、G13;由底層之單位迴圈執行,本套件之鉤子決定)

- **G1**:中間之年缺少、只剩其一、損壞、內容不合者下輪重取該年(與相鄰之須取之年併為一個查詢).測試:`api-save` V3.
- **G2**:過去之年回空寫記號`unconfirmed`並記入`missing`(其後略過且仍回報;`recheckMissing`重驗);今年回空不寫(`nPending`);代號於資料集無任何列為`failed`(`marketNotFound`),不當成已是最新.測試:`api-save` V4、V10;`api-download` A5.
- **G3**:某年之列不合格只該年失敗(`invalid`,不重試、不停抓;多年之查詢改逐年重取),某查詢之請求失敗只及其涵蓋之年,他年照常;下輪只重取失敗之年.頁之**形狀**不合格(非JSON、非陣列、超過`limit`、項非物件)屬端點異常,依底層之政策重試、用盡停抓同主機(刻意,不屬本條).測試:`api-save` V5、V5b、V5c、V6.
- **G13**:新回應少了已存之週時保留舊列並記入`notInResponse`(`status`為`anomaly`),不自動刪除;同週值改變計入`changed`.測試:`api-save` V7.
- 續存:已存且已過開放期之年略過(不請求、不寫),開放中之年每輪重取,內容不變不寫;`refetchRecent`、`refetchDays`強制重取.測試:`api-save` V2、V11.

### CF-H1 回應之完整(單一擁有者:`src/cotAdapter.mjs` listUnits、buildYear)

- 每輪(及每次下載)先以一個請求取各年之列數(`date_extract_y`分組);某年之回應列數少於所示者為不完整,`invalid`(`incomplete`)、不寫、不覆蓋既有之檔;各年列數之回應須為陣列、筆數小於上限、年為4位數且不重複、列數為正整數,否則`invalidResponse`.
- 測試:`api-save` V8;`unit-adapter` P5、P6.

### CF-REQ 請求之內容與分類(單一擁有者:`src/query.mjs`;重試與節制在w-dwdata-source)

- `GET <endpoint>resource/<資料集代號>.json`;各年列數之查詢只含`$select`、`$where`、`$group`、`$order`、`$limit`;各列之查詢只含`$select`(`:*,*`)、`$where`(市場、報告日起訖皆含)、`$order`(報告日、識別遞增)、`$limit`;只送`Accept: application/json`.
- 頁之形狀不合格(非JSON、非陣列、超過`limit`、項非物件)為`invalidResponse`(重試,用盡由底層停抓同主機);逐列不合格不歸此類(見CF-UNIT G3).
- 測試:`api-download` A1、A2、A8~A12、A14.

### CF-DL 下載與分頁(單一擁有者:`src/cotAdapter.mjs` pageRows、fetchRun)

- 滿頁時下一頁自該頁末列之報告日起(含),已取得之識別略過(內容不同為`idConflict`);整頁同一報告日而無法前進為`overflow`;同一報告日兩列為`duplicate`;下載任一單位失敗回`undefined`.
- 測試:`api-download` A3~A7;`api-save` V9.

### CF-MKTS 市場一覽(單一擁有者:`src/cot.mjs` listMarkets、`src/query.mjs`)

- 單一請求(經底層之`createRequester`),依代號與名稱分組;`opt.like`轉大寫之子字串;筆數達`limit`視為可能截斷(不合格).
- 測試:`api-markets` M1~M6.

### CF-SYNC 同步(單一擁有者:`src/cot.mjs` syncCot;計時在w-dwdata-source之createSync)

- 建立時檢測並取快照(無效即同步拋、不建計時器);`run`立即一輪,`stop`後不再呼叫觀察回調;`label`為`'cftc'`(不含資料名稱).
- 測試:`api-save` V14.

### CF-FIX 測試夾具與模擬來源

- 真實夾具(`test/fixtures/`,2026-12-02實查之原始JSON):`raw_133741_*`、`raw_133LM1_*`、`raw_146022_*`、`columns_tff.txt`、`created_133741_*`.模擬來源`test/tools/socrata.mjs`依路徑與SoQL回應各年列數、市場一覽與各列(值逐列相異).api測試檔皆擋下非本機之連線並於結束時斷言0次.

### CF-STD 標準檔

- `package.json`(name、version 1.0.0、dependencies `w-dwdata-source ^1.0.1`、`wsemi ^1.9.94`;scripts只`test`與`deploy`)、`script.txt`逐字同w-dwdata-binance、`toolg/`依dspec〈自有套件之發布與建置腳本〉(gDistRollup以`'./src'`、`'./dist'`,外部模組path、fs、zlib、crypto).

## 破壞性變更紀錄

- 1.0.0(首版):相對於提案之原型(未發布)——存檔由每年一個CSV改為w-dwdata-source之年單位(`<年>.body.gz`、`.head.json`,位置加`cftc/`一段);`readCot`改非同步;`saveCot`之回傳改為底層之結果物件;`syncCot`之事件改為底層之`syncRun`、`syncDone`、`syncSkip`;`opt.dayStart`之預設由2006-01-01改為市場最早之年.

## 變異驗證(鑑別力)

- 腳本為一次性(結案即刪);要重跑時依下列清單重寫:鏡像根(複製`src`、`test`、`package.json`至`./tmp/<案>/mirror`,裸名匯入向上解析至套件之`node_modules`),逐項植入單點變異、`--no-parallel`跑全套、還原並驗逐位元組相同;錨點不存在或不唯一即報失敗.清單與結果見`sgud/exp/experience.md`〈2026-12-03 變異〉.

## 站點與判準(實測;公開端點,不帶金鑰)

- **端點**:`https://publicreporting.cftc.gov/resource/<代號>.json`(Socrata SODA);回應頭無頻率限制欄位(2026-12-02、12-03).
- **資料集**:`gpe5-46if` TFF - Futures Only(90欄;47,612列;2006-06-13 ~ 2026-11-24;149個契約代碼,含`12460+`、`20974+`、`13874+`);`yw9f-hn96` TFF - Combined(欄位相同);Legacy(`6dca-aqww`、`jun7-fc8e`,133欄)與Disaggregated(`72hh-3qpy`、`kh3c-gbw2`,194欄)未收.
- **欄位**:JSON之各欄值皆為字串;值為空時該鍵不輸出;列級系統欄位須`$select=:*,*`(另回`:id`、`:version`,本套件不取).
- **各年之列數**(2026-12-03實測):`$select=date_extract_y(report_date_as_yyyy_mm_dd) as y,count(*) as n`、`$group=y`可用;133741:2018 39、2019~2023各52、2024 53、2025 52、2026 47(至2026-11-24);不存在之代號回HTTP 200之`[]`.
- **報告日**:星期分布週二47,048、週一531、週三33;BTC 451週中週一5(週二為假日).
- **名稱**:同一代號之名稱隨交易所改名而變(`133LM1`於2025-07-22改名);名稱含逗號與雙空白;`cftc_market_code`之`CME`與`CME `交替.
- **錯誤形狀**:SoQL錯HTTP 400(`code: 'query.compiler.malformed'`);資料集不存在HTTP 404(`code: 'dataset.missing'`).
- **公布日**:CFTC公布日程頁(2026-12-03讀取):「The Commitments of Traders reports are released at 3:30 p.m. Eastern time. The Futures Only reports and Futures and Options Combined reports are usually released on Friday. ... Federal holidays may delay release by one or two days.」2026年:1月05*、09、16、23、30;2月06、13、20、27;3月06、13、20、27;4月03、10、17、24;5月01、08、15、22、29;6月05、12、22*、26;7月06*、10、17、24、31;8月07、14、21、28;9月04、11、18、25;10月02、09、16、23、30;11月06、16*、20、30*;12月04、11、18、28*.實測2026-11-10之報告於11-16(週一)20:30Z上傳、11-24之報告於11-30(週一)20:30Z上傳.
- **非預期之延後之成因**(CFTC Historical Special Announcements,2026-12-03讀取):2023年2~3月ION資安事件致資料延誤、依序補發(2023-01-31 ~ 03-14之7週);2025-01-09國喪休館,2025-01-07之報告改於01-13公布;2025-10-01 ~ 11-12政府停擺,其後依序補發(2025-09-30 ~ 12-23之13週;補發日程表列於同頁);另2018-12-22 ~ 2019-01政府停擺期間停發.
- **整批載入**:報告日2022-09-06以前之列之`:created_at`皆為`2022-09-13T14:16:09.004Z`(BTC 231列、ETH 75列).
- **條款**:CFTC網站政策(Web Policy,2026-12-03讀取):「Government information at the CFTC website is in the public domain. Public domain information may be freely distributed and copied, but it is requested that in any subsequent use the CFTC be given appropriate acknowledgement.」

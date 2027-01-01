# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

本套件為美國商品期貨交易委員會(CFTC)「交易人持倉報告」(Commitments of Traders,COT)之下載、存檔、續抓與公布日估算:金融期貨(TFF)之機構分類持倉.建於家族共用底層`w-dwdata-source`(請求、重試、節制、停抓、單位存檔與補抓、同步、選項之讀取皆由底層負責;本套件只答鉤子與入口).需求出處:使用端(Gitea #273).

測試:`npm test`(只連本機假伺服器);單檔:`npx mocha --no-parallel test/<檔> --timeout 180000`(以套件根為工作目錄).連網之手動核對:`node test/tools/liveNetwork.mjs [項目...] [--no-retry]`(不在`npm test`內;印出實際之請求數).本套件無e2e,改動範圍 → e2e檔之對照:不適用.

## 軸

- **資料集**:`tff`(TFF - Futures Only,`gpe5-46if`)、`tffCombined`(TFF - Combined,`yw9f-hn96`).
- **入口**:`downloadCot`、`saveCot`、`syncCot`、`readCot`、`listMarkets`、`getRelease`.
- **市場之指定**:契約代碼(6個英數字或加號,不分大小寫;含`+`者)、市場名稱(只`downloadCot`).
- **資料根目錄**:一般、純空白(半形、全形)、含純空白之段、Windows保留裝置名、以點或空白結尾之段、同一資料夾之不同寫法.
- **單位(年)之既有狀態**:不存在、合格、只剩本體或表頭、本體損壞、雜湊或端點不符、記號(`unconfirmed`)、無法讀取(底層`readError`).
- **單位之開放**(界線 = 該年最後一份報告之估算公布時刻加`timeGrace`):界線之前(今年、去年至界線)、界線之後而已存之檔取得於界線之前、界線之後而已存之檔取得於界線之時或之後(關閉)、界線之後而無合格之檔.
- **回應**:合格(空、一頁、滿頁、多頁、跨頁重複)、各年列數(空、合格、不合格、缺某年而列有該年)、HTTP(2xx、400、404、429、5xx)、連線中斷、形狀不合格、逐列不合格(缺必要欄、報告日超出請求或倒退、代號或名稱不符、同一報告日兩列、跨頁同識別內容不同)、列數少於各年之列數(不完整)、整年消失(過去之年、今年)、市場一覽之筆數達`limit`.

## 規則

### CF-API 對外介面(單一擁有者:`src/WDwdataCftc.mjs`、`src/cot.mjs`)

- 預設匯出`WDwdataCftc()`回傳`{ downloadCot, saveCot, syncCot, readCot, listMarkets, getRelease }`;簽章`downloadCot(market, dateStart, dateEnd, opt)`、`saveCot(name, code, opt)`、`syncCot(name, code, opt)`、`readCot(fdData, name, code, opt)`、`listMarkets(opt)`、`getRelease(date)`.
- `saveCot`回w-dwdata-source之結果物件;`readCot`為非同步(底層`runRead`);`downloadCot`、`listMarkets`失敗回`undefined`(不回部分結果).
- 存檔、讀取與同步只收契約代碼;下載另收市場名稱.
- 測試:`api-entrances` E1.

### CF-OPT 參數之檢測(單一擁有者:`src/opts.mjs`;讀取經w-dwdata-source之opts)

- dspec〈輸入參數之檢測機制〉:一般參數(`market`、`dateStart`、`name`、`code`、`readCot`之`fdData`)必給,無效即拒(K2);`dateEnd`為帶預設之位置參數(未給為取至最新,給了即檢);opt本身給了而非一般物件即拒(V4丙,`rejectOpt`);嚴格鍵給了而無效即拒、不改用預設:`opt.proxy`(會連網之四個函數給了即拒,§11第655行是否連網;`readCot`不連網,不讀此鍵)、`opt.endpoint`(下載來源,第655行)、`opt.dataset`(資料口徑,第656行)、`opt.fdData`(寫入目標,第660行)、`opt.dayStart`/`opt.dayEnd`(資料範圍)、`opt.refetchDays`/`refetchRecent`/`recheckMissing`、`opt.like`(取哪些);執行參數無效改用預設(K3、V5;`opt.debug`時經`opt.funLog`或`console.warn`警告,不含值).每鍵只讀一次之快照(V11);訊息`invalid <名稱>: must ...`(V19)、不帶輸入值(V20);全部檢測先於任何連網、建夾、寫檔(V17);Promise之入口reject,`syncCot`(工廠)與`getRelease`同步拋(V16).
- 預設(來源所給):`timeRequestGap` 1000、`timeRequest` 60000、`timeGrace` 60日、不送User-Agent、`limit` 5000(100~50000)、`timeSyncInterval` 6小時.
- 資料根目錄之內容:`saveCot`、`syncCot`之`opt.fdData`由底層檢(`nonBlank`、`winName`:非純空白、不含純空白之段、於Windows不含保留裝置名〔不含副檔名者〕或以點、空白結尾之段),先於連網與建夾;`readCot`之`fdData`在`checkFdData`只帶`nonBlank`,不帶`winName`(刻意不套:只供讀取之路徑,同底層帳本SRC-PATH-1;此類夾不存在即回`[]`).`readCot`自檢而不留給底層,使訊息之名稱為`fdData`;另以`rootName: 'fdData'`交`runRead`,使`fdData`本身合格而工作目錄含純空白之段者(組成絕對路徑後才由底層拒絕)之訊息亦為`fdData`(底層晚於1.0.27之版本支援;其前之版本略過此鍵,名稱為`ctx.root`).讀取入口全集1個(`readCot`).盤點:`src/`內搜`runRead\(`(站點僅`cot.mjs`之`readCot`,須帶`rootName`);`src/`內搜`chkPath`,站點僅`opts.mjs`之`checkFdData`.
- `timeGrace`之範圍由底層定(w-dwdata-source ≥ 1.0.2:非負安全整數;負值改用預設);預設由本套件給(`RUN_DEFAULTS`).
- 測試:`api-entrances` E2~E13;`api-download` A13;`api-save` V2(大於24.8日者照用).

### CF-REL 公布日之估算(單一擁有者:`src/release.mjs`)

- 公布日 = 報告日當週之週五,該週**週三至週五**每有一個美國聯邦假日即順延一個營業日(週一、週二之假日不順延);公布時刻為美東15:30.聯邦假日表含六月節(2021起).某年最後一份報告為該年最後一個週二(遇假日為其前一日),其估算公布時刻供開放中之年之判斷.
- 週三至週五之假日以**固定三步**走訪(自週二起加1~3日);不得以日期字串之大小為迴圈終止條件(超出`9999-12-31`或日期無效時`addDay`回`''`,`''`之比較恆成立而永不終止).
- 內部函數之無效輸入回`''`(同wsemi之日期函數):`releaseDateOf(date)`遇不是存在且標準寫法之日期字串(含非字串)、該週週五超出0000~9999或公布日不可表示者;`lastReportDateOf(y)`(收年份)遇超出0000~9999之年.公開之`getRelease`先檢查而拋錯.
- 順延迴圈以`isBusinessDay(r)`遞減計數,`isBusinessDay('')`為`false`,故`r`不得變為`''`:週五為`''`或9999-12-31者先回傳;假日集合另剔除超出0000年之移補所得之`''`(否則`isHoliday('')`為真).兩道任一在即不懸置,同時拿掉則`releaseDateOf('0000-01-01')`永不返回(`unit-release` L15).
- 公布日超出西曆9999年者(`date`所在週之週五為`9999-12-31`,即10000年元旦之放假日):`releaseDateOf`回`''`,`getRelease`拋`invalid date: must be 9999-12-24 or earlier`.
- 依據:CFTC公布日程(2026-12-03讀取,52個公布日全數相符)、`:created_at`(220週中199週相符;其餘21週之成因見〈站點與判準〉).估算不含非預期之休館、停擺與補發.
- 已知限制:`holidaysOfYear(9999)`不含`9999-12-31`(10000年元旦之放假日;該週之公布日已依上條視為不可表示).
- 測試:`unit-release` L1~L10、L12~L16、L19.

### CF-DATE 曆法運算(單一擁有者:wsemi;`src/dates.mjs`只留日期判斷)

- 星期一律`getDayOfWeek`、某月第n個星期幾一律`getMonthNthDayOfWeek`(n為-1是最後一個)、加減日一律`addDay`、時區換算一律`date2dayTZ`與`time2msTZ`、日期是否存在一律`isday`;本套件不自寫星期、加減日、月末日、閏年與時差之計算.固定日期之假日只以字串組出`'YYYY-MM-DD'`(`monthOf`),其合法性與星期交給wsemi.
- `isDate` = `isday`且年份在`MIN_YEAR`(1900)以後:資料合理性下限(本套件之TFF資料自2006年起、公布日之估算自1986年起),早於1900者必非本來源之資料.
- 盤點:`src/`內搜`Date\.UTC|getUTC|setUTC|new Date|Date\.parse|86400000|Intl\.|DateTimeFormat`,允許之站點僅:`release.mjs`之`getRelease`(毫秒轉ISO字串)與`yearReleaseEndMs`(解析該字串)、`cotAdapter.mjs`之`isOpen`(解析已存之取得時刻)、`opts.mjs`之`DAY_MS`(期間長度,非曆法運算).
- 測試:`unit-release` L12~L19、`unit-datasets` D9.

### CF-CLK 美東時鐘(單一擁有者:`src/etClock.mjs`;時區名`America/New_York`只在此)

- 鉤子之`clock`:`dayOf(ms)`為`date2dayTZ(ms, 'America/New_York')`(含日光節約)、`midnightOf(day)`為該日00:00之時刻(`time2msTZ`;日光節約之轉換在凌晨2點,轉換日之00:00取轉換前之時差);公布時刻(15:30)經同檔之`etMsOf`.
- 取不到值(wsemi回`null`或`''`:Node缺ICU之時區資料、`ms`不是時刻或年份超出0000~9999)一律拋固定訊息(`can not get the offset of America/New_York`、`can not get the date of America/New_York`);不得把`null`交給`new Date`(會成1970年).`dayOf`只收數字,由`etDayOf`自行判定型別:`date2dayTZ`另收`Date`物件(鉤子之契約為毫秒),該函數未擔保,故保留;數字字串則自wsemi 1.9.135實測已回`''`(1.9.98時當成毫秒).`midnightOf`對非有效日期回`NaN`(先以`isday`擋下,免陣列等經字串化而被接受).
- 結果不依執行環境之時區.測試:`unit-release` L11、L17~L19(多時區以子行程`env.TZ`並斷言`getTimezoneOffset`已生效).

### CF-ROW 列之欄位與解析(單一擁有者:`src/datasets.mjs`)

- 來源90欄各對應恰一個回傳之鍵(74數值、16文字)加`:created_at`、`:updated_at`(共92欄);數值欄未給、空字串、無法轉者為`null`(不補值);文字欄去首尾空白,`market`逐字保留;必要欄`date`、`code`、`market`、`id`.讀取時另加`releaseDate`、`releaseAt`.
- 數值欄之結果一律為有限數或`null`(寫法合格而超出可表示之範圍者為`null`);`createdAt`、`updatedAt`之日期與時分秒皆須真實存在(`istime`),否則為`null`(秒之小數至多9位,不收閏秒60).存檔保存來源之原值,判準改變不使既有存檔失效.
- 控制字元(文字欄、市場名稱、代號之檢核)指U+0000~U+001F與U+007F(`reCtrl`);U+0080~U+009F照收並逐字保留.
- 測試:`unit-datasets` D1~D10、D15、D16.

### CF-BODY 年單位之本體(單一擁有者:`src/datasets.mjs` pickRaw、serRaws、parseBody)

- 本體 = 該年各列之來源原值(只取`SOURCE_KEYS`中來源有給之鍵,依其次序;Socrata之`:id`、`:version`與未知之鍵不取)依報告日遞增之JSON(UTF-8);同內容同位元組.
- `parseBody`(鉤子`checkStored`):JSON陣列且至少一列、每列一般物件且`rawToRow`合格、報告日皆在該年且嚴格遞增、識別不重複、代號(或名稱)相符、且重組後與本體逐位元組相同(正規形;未知之鍵由此攔下).記號(`unconfirmed`)之本體為空.
- 測試:`unit-datasets` D11、D12;`unit-adapter` P1、P4.

### CF-MKT 市場之指定與資料夾(單一擁有者:`src/datasets.mjs` parseMarket、folderOfCode)

- 代號轉大寫;名稱須含` - `、至多200字元、無控制字元(定義見CF-ROW).資料夾名為代號之`+`換`_`(一對一).
- 測試:`unit-datasets` D13、D14、D16;`api-save` V12.

### CF-ADP 鉤子(單一擁有者:`src/cotAdapter.mjs`)

- `source` `'cftc'`、`dir` `[<資料集之資料夾>, <代號之資料夾>]`(依名稱者`'byName'`,只供下載)、`datasets` `['cot']`、`clock` 美東、`fmt` `'json-rows'`、`commit` `'merge'`(鍵為報告日;同日新值為準計`changed`,舊日保留計`notInResponse`)、`classifyStatus`(400/404之Socrata錯誤代碼).
- `isUnitKey`:4位數之年且不早於1986;`isOpen(unit, env, stored)`:界線(`該年最後一份報告之估算公布時刻 + timeGrace`)之前開放;界線之後,`stored.fetchedAt`(合格之已存資料或記號)早於界線者仍開放,等於或晚於者關閉,無法解析者開放(寧重取);`classifyEmpty`:今年(美東)以後`transient`,過去`unconfirmed`;`isMissing`恆false.
- 一個查詢(可分頁)供數年時,`obtain`之`ok`與`empty`帶`fetchedAt`(第一頁之`env.fetch`時刻),底層據以記表頭之取得時刻(處理中跨過界線者不誤記為界線之後取得).
- 失敗之`request`:`listUnits.failed`帶各年列數請求之序號;`obtain`之請求失敗原樣傳回;單一回應即可判定之逐列不合(invalidRow、dateOutOfRange、marketMismatch、overflow)帶該頁之`request`;須比對多列或計數者(idConflict、duplicate、incomplete、noCount)不帶;`marketNotFound`不帶.
- 各年列數之快取用`env.cache`,不放`env.shared`:每次呼叫恰一個鉤子(一市場一資料集),共用不減請求;日後若一次呼叫多鉤子且查詢相同,改放`env.shared`並以資料集與市場組鍵.
- 以w-dwdata-source之`checkAdapterContract`驗契約.
- `rowsOf`之列帶公布日之估算:週一至週五依CF-REL,週六、週日為`null`;其他錯誤不吞(含`date`不是存在之日、早於1986年者;由底層以`can not convert rows`回報).
- 已知限制:`mergeBodies`以報告日為鍵;來源若改某列之報告日而識別不變,合併後同一識別兩列而過不了`checkStored`,底層記`mergeError`、保留舊檔(實測之識別含報告日,未見此情形;須使用者刪該年之兩檔後再存).
- 測試:`unit-adapter` P1~P7;`api-save` V16~V18(界線與取得時刻;以注入之牆鐘經底層`runSave`).

### CF-UNIT 年單位、補抓與失敗政策(G1、G2、G3、G13;由底層之單位迴圈執行,本套件之鉤子決定)

- **G1**:中間之年缺少、只剩其一、損壞、內容不合者下輪重取該年(與相鄰之須取之年併為一個查詢).測試:`api-save` V3.
- **G2**:過去之年回空寫記號`unconfirmed`並記入`missing`(其後略過且仍回報;`recheckMissing`重驗);今年尚無存檔而回空者不寫(`nPending`);代號於資料集無任何列為`failed`(`marketNotFound`),不當成已是最新.測試:`api-save` V4、V10;`api-download` A5.
- **G3**:某年之列不合格只該年失敗(`invalid`,不重試、不停抓;多年之查詢改逐年重取),某查詢之請求失敗只及其涵蓋之年,他年照常;下輪只重取失敗之年.頁之**形狀**不合格(非JSON、非陣列、超過`limit`、項非物件)屬端點異常,依底層之政策重試、用盡停抓同主機(刻意,不屬本條).測試:`api-save` V5、V5b、V5c、V6.
- **G13**:新回應少了已存之週時保留舊列並記入`notInResponse`(`status`為`anomaly`),不自動刪除;同週值改變計入`changed`.開放中之年有`notInResponse`者表頭之取得時刻不前進(底層),故界線之後仍每輪重取並回報;補回遺失之表頭時舊鍵有缺席者亦同.已存之檔合格而整年自來源消失者(**含今年**)同樣記入`notInResponse`、`status`為`anomaly`、舊檔保留,不計`nPending`.測試:`api-save` V7、V19、V20、V21.
- 續存:已存且已關閉之年略過(不請求、不寫),開放中之年每輪重取,內容不變不寫本體;界線之後之確認重取內容不變者只更新表頭(`refreshed`,計`nUnchanged`);`refetchRecent`、`refetchDays`強制重取.測試:`api-save` V2、V11、V16、V17.
- 不合格之已存檔(底層):不論本體可否解析,本輪空回應者一律不寫記號、不動原檔,記`unrepaired`(`status`為`failed`);有回應者,可解析之本體作合併基準;讀取遇只剩本體者拒絕.測試:`api-save` V3、V4b、V21.
- 並行:同一行程內同一資料夾之存檔依序執行,以資料夾之實際位置判定(Windows之大小寫不同者為同一夾).測試:`api-save` V13、V22.
- 已知限制(本套件之列舉):應有之年自各年列數所見最早之年起,來源整年移除最早之年時舊檔保留而不重取、不回報.

### CF-H1 回應之完整(單一擁有者:`src/cotAdapter.mjs` listUnits、buildYear)

- 每輪(及每次下載)先以一個請求取各年之列數(`date_extract_y`分組);某年之回應列數少於所示者為不完整,`invalid`(`incomplete`)、不寫、不覆蓋既有之檔;**有列而各年列數無該年者**`invalid`(`noCount`,缺值不當成零);無列而各年列數亦無該年者為空回應;各年列數之回應須為陣列、筆數小於上限、年為4位數且不重複、列數為正整數,否則`invalidResponse`.
- 取捨:兩查詢之間來源新增某年首筆者該輪該年`noCount`,下輪即成.
- 測試:`api-save` V8;`unit-adapter` P5、P6.

### CF-REQ 請求之內容與分類(單一擁有者:`src/query.mjs`;重試與節制在w-dwdata-source)

- `GET <endpoint>resource/<資料集代號>.json`;各年列數之查詢只含`$select`、`$where`、`$group`、`$order`、`$limit`;各列之查詢只含`$select`(`:*,*`)、`$where`(市場、報告日起訖皆含)、`$order`(報告日、識別遞增)、`$limit`;只送`Accept: application/json`.
- 頁之形狀不合格(非JSON、非陣列、超過`limit`、項非物件)為`invalidResponse`(重試,用盡由底層停抓同主機);逐列不合格不歸此類(見CF-UNIT G3).
- 測試:`api-download` A1、A2、A8~A12、A14.

### CF-DL 下載與分頁(單一擁有者:`src/cotAdapter.mjs` pageRows、fetchRun)

- 滿頁時下一頁自該頁末列之報告日起(含),已取得之識別略過(內容不同為`idConflict`);整頁同一報告日而無法前進為`overflow`;同一報告日兩列為`duplicate`;下載任一單位失敗回`undefined`,紀錄之`kind`逐列不合者為`invalid`(w-dwdata-source ≥ 1.0.2,與存檔一致).
- 測試:`api-download` A3~A7、A10;`api-save` V9.

### CF-MKTS 市場一覽(單一擁有者:`src/cot.mjs` listMarkets、`src/query.mjs`)

- 單一請求(經底層之`createRequester`),依代號與名稱分組;`opt.like`轉大寫之子字串;筆數達`limit`視為可能截斷,回`undefined`.
- **達`limit`是使用端所給之值太小,不是來源異常**:分類為`badRequest`(`code`為`LIMIT_CODE`,即`limit`),只送一次、不重試、不停抓同主機,紀錄另加一句指明`opt.limit`.先驗形狀再比筆數:非陣列或有項不合者仍為`invalidResponse`(重試,用盡停抓).
- 同形判定之刻意不同者:各年列數(`classifyYears`)之上限1000為內部常數,使用端改不了,達到即來源異常,留`invalidResponse`;各列之頁(`classifyRows`)筆數等於`limit`是滿頁而續取,超過才是端點未依`$limit`,留`invalidResponse`;整頁同一報告日之`overflow`只使該年`invalid`,不重試、不停抓.盤點:`git grep -n "limit" -- src/query.mjs src/cotAdapter.mjs`.
- 測試:`api-markets` M1~M8.

### CF-SYNC 同步(單一擁有者:`src/cot.mjs` syncCot;計時在w-dwdata-source之createSync)

- 建立時檢測並取快照(無效即同步拋、不建計時器);`run`立即一輪,`stop`後不再呼叫觀察回調;`label`為`'cftc'`(不含資料名稱).於`syncDone`之回調內`run`者立即開新一輪;`stop`後前一輪未結束再`run`者,新一輪於其結束後開始,兩輪不並行(底層).
- 測試:`api-save` V23、V14(以底層之`test/tools/syncStop.mjs`之`stopAtSyncDone`於回調內停止).

### CF-FIX 測試夾具與模擬來源

- 真實夾具(`test/fixtures/`,2026-12-02實查之原始JSON):`raw_133741_*`、`raw_133LM1_*`、`raw_146022_*`、`columns_tff.txt`、`created_133741_*`.模擬來源`test/tools/socrata.mjs`依路徑與SoQL回應各年列數、市場一覽與各列(值逐列相異).api測試檔皆擋下非本機之連線並於結束時斷言0次.

### CF-STD 標準檔

- `package.json`(name、dependencies `w-dwdata-source ^1.0.26`、`wsemi ^1.9.132`;scripts只`test`與`deploy`)、`script.txt`逐字同w-dwdata-binance、`toolg/`依dspec〈自有套件之發布與建置腳本〉(gDistRollup以`'./src'`、`'./dist'`,外部模組path、fs、zlib、crypto).dist內含w-dwdata-source與wsemi(非外部模組),升底層或wsemi後須重建dist.

## 破壞性變更紀錄

- 晚於1.0.24:`readCot`之資料根目錄由底層拒絕時,訊息之名稱由`ctx.root`改為`fdData`(CF-OPT;底層晚於1.0.27之版本起生效).
- 晚於1.0.23(外審之修正與改用w-dwdata-source 1.0.26):`listMarkets`筆數達`limit`由重試後停抓改為只送一次、不停抓(`kind[badRequest]`、`code[limit]`);數值溢位由`Infinity`改`null`;`createdAt`、`updatedAt`之日期或時刻不存在者由原樣回傳改`null`;資料根目錄純空白或含純空白之段者拒絕,寫入者於Windows另拒保留裝置名與以點、空白結尾之段;`name`為全形空白等者拒絕;底層帶來者:不合格之檔而來源無資料一律`unrepaired`(原本體可解析者為`notInResponse`)、補回表頭而舊鍵缺席者每輪重取並回報、`syncDone`之回調內`run`立即開新一輪、`stop`後未結束再`run`不再送`syncSkip`、`attempt`與`syncRun`之回調內停止即不送出.使用端之改法見README〈Breaking changes〉.
- 晚於1.0.4(星期與美東時鐘改用wsemi):六個公開函數之回傳不變(新舊逐日對拍1986~9999年,`getRelease`之回傳與訊息0差異);執行環境缺美東時區資料時,`getRelease`與未給迄日之`downloadCot`由`Intl`之`RangeError`改拋固定訊息.只深層匯入內部模組者:`src/dates.mjs`不再匯出`toMs`、`fromMs`、`weekday`;`src/etClock.mjs`不再匯出`etOffsetAt`,改匯出`etMsOf`;內部函數`releaseDateOf`遇`null`、數字、物件回`''`(原拋`TypeError`)、`isBusinessDay`遇不存在之日為`false`(原依進位後之星期),`isHoliday`遇年份部分非數字之字串為`false`(原拋`RangeError`);年份0~99之假日、最後一份報告與公布日改依正確星期;`etClock.dayOf`只收數字,非時刻或超出0000~9999拋固定訊息(原`RangeError`、非標準寫法之字串或把字串、`null`解讀為時刻)、年份0~99回四位年;`etClock.midnightOf`於1883-11-18(含)以前依地方平時(原拋錯);`withRelease`對不是存在之日者一律拋錯;相依需`wsemi ≥ 1.9.98`.
- 1.0.4(日期處理改用wsemi):`getRelease`對西曆9999-12-27 ~ 12-31之日期原永不返回,現拋`invalid date: must be 9999-12-24 or earlier`;`src/dates.mjs`不再匯出`addDays`(內部模組);內部函數`releaseDateOf`、`lastReportDateOf`遇無效或超界之輸入回`''`(原照算或拋`RangeError`);相依需`wsemi ≥ 1.9.97`.公開函數於1986-01-01 ~ 9999-12-25之回傳不變(新舊逐日對拍0差異).
- 晚於1.0.1(改用w-dwdata-source 1.0.2之調適):`failed`每筆多`request`;不合格之舊檔而來源無資料者`unrepaired`(原為寫記號);`readCot`遇只剩本體之年拒絕(原為略過該年);`downloadCot`逐列不合之紀錄`kind[invalid]`(原`obtainError`);界線內存過之年於界線之後多重取一次(只更新表頭或補週);各年列數缺某年而有列者`invalid`(原照存);`opt.timeGrace`可大於約24.8日.
- 1.0.0(首版):相對於提案之原型——存檔由每年一個CSV改為w-dwdata-source之年單位(`<年>.body.gz`、`.head.json`,位置加`cftc/`一段);`readCot`改非同步;`saveCot`之回傳改為底層之結果物件;`syncCot`之事件改為底層之`syncRun`、`syncDone`、`syncSkip`;`opt.dayStart`之預設由2006-01-01改為市場最早之年.

## 變異驗證(鑑別力)

- 清單為一次性(結案即刪);跑器用底層之`node_modules/w-dwdata-source/test/tools/mutate.mjs`:複製至`./tmp/<案>/`,旁置本套件之`mutations.mjs`(匯出`MUTATIONS`:`{ id, file, desc, anchor, repl }`),以套件根為工作目錄`node ./tmp/<案>/mutate.mjs --out ./tmp/<案>/out`(鏡像根只複製`src`、`test`、`package.json`;錨點不唯一即報).清單見`sgud/exp/experience.md`〈2026-12-03 變異〉、〈2026-12-03 改用1.0.2〉、〈2026-12-03 日期處理改用wsemi〉與〈2026-12-04 星期與美東時鐘改用wsemi〉.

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

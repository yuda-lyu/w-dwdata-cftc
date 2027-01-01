# 回饋

任務結束時對自有套件、全域技能、全域設定之調整提案(一條一列;依全域設定〈任務結束時之要求回饋〉).回饋只是紀錄與提案,不因此自行修改他套件、全域技能或全域設定.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-03 | 自有套件 | w-dwdata-source | `readRun`以`use: 'timer'`讀`opt.timeGrace`(上限2147483647毫秒,約24.8日),而`timeGrace`不是計時器之延遲、只與時刻相加比較;來源所給之預設可大於此(本套件為60日),使用者卻無法設定同量級之值(給了即被改回預設).建議改以非負安全整數讀取(或另立上限常數),並於JSDoc寫明 | w-dwdata-source `src/opts.mjs` readRun之`timeGrace`;本套件`api-save`首輪V2失敗(給20年被改回預設) |
| 2026-12-03 | 自有套件 | w-dwdata-source | `invalidResponse`用盡即停抓同鍵(預設同主機、冷卻10分鐘、行程內跨輪);來源之列級內容不合格若被歸為`invalidResponse`,一個決定性之壞列會停掉同主機之全部報表.建議於README或`createRequester`之JSDoc寫明「逐列之內容檢核宜在obtain以`{ kind: 'invalid' }`回報,classify只驗形狀」 | 本套件`src/query.mjs` classifyRows、`src/cotAdapter.mjs` pageRows之設計;w-dwdata-source `src/request.mjs` 用盡停抓之段 |
| 2026-12-03 | 自有套件 | w-dwdata-source | 分頁型來源(相鄰缺年一請求)常需「回應是否完整」之核對(H1),本套件以每輪一個分組計數查詢實作;若日後其他分頁型來源亦需,可於底層之玩具來源或README補一個「listUnits取各單位之列數供obtain核對」之範例 | 本套件`src/cotAdapter.mjs` listUnits、buildYear |
| 2026-12-03 | 處置 | w-dwdata-source | 承「`timeGrace`上限約24.8日」列:w-dwdata-source 1.0.2已改以非負安全整數讀取(R5);本套件之測試改回直接給大值 | w-dwdata-source README、`src/opts.mjs` readRun;本套件`api-save` V2 |
| 2026-12-03 | 處置 | w-dwdata-source | 承「逐列檢核宜在obtain回invalid」列:1.0.2之README與JSDoc已寫明(R6) | w-dwdata-source README〈鉤子〉 |
| 2026-12-03 | 處置 | w-dwdata-source | 承「計數核對之範例」列:1.0.2之`test/tools/toyAdapters.mjs`之`makeYearlyAdapter({ verifyCounts: true })`與README(R7);本套件據其「計數缺值不當成零」改為`noCount` | w-dwdata-source README〈分頁型來源核對回應完整〉 |
| 2026-12-03 | 自有套件 | w-dwdata-source | `test/tools/mutate.mjs`固定匯入同夾之`./mutations.mjs`,使用端要沿用跑器須複製跑器與清單至自己之暫存夾;建議接受`--list <path>`(清單路徑),使用端即可直接呼叫 | `node_modules/w-dwdata-source/test/tools/mutate.mjs`;本套件本輪之作法 |
| 2026-12-03 | 自有套件 | w-dwdata-source | 空回應分類為`transient`時先於「已存資料」之判斷即返回(只計`nPending`),已有資料之單位整單位自來源消失時不記`notInResponse`/`shrunk`,`status`可為`upToDate`;建議有已存資料時仍回報縮減(或讓`classifyEmpty`取得已存狀態) | `node_modules/w-dwdata-source/src/units.mjs`之`o.kind === 'empty'`段;本套件之今年資料消失情形 |
| 2026-12-03 | 自有套件 | wsemi(`addDay`、`addYear`、`getMonthLastDay`之使用說明) | 以此類回`''`之函數取代自寫日期函數時,「以日期字串比較為終止條件」之迴圈(`for (d = a; d <= b; d = addDay(d, 1))`)在超出9999-12-31或輸入無效時永不終止(`''`小於任何日期字串);建議於函數說明或改寫對照提醒改用固定次數或先判`''`,各使用端之改寫(日迴圈)宜逐一盤點 | 本套件`src/release.mjs` releaseDateOf之改寫;`unit-release` L14、L15 |
| 2026-12-03 | 自有套件 | w-dwdata-source | `test/tools/mutate.mjs`只能以工作目錄下之`test`跑變異;「以改前之測試檔重跑同批變異」須另建鏡像根並改跑器之mocha路徑.建議接受測試夾與mocha根之參數 | `node_modules/w-dwdata-source/test/tools/mutate.mjs`之`mocha`與`copyDir`;本套件本輪之作法 |
| 2026-12-04 | 自有套件 | w-dwdata-source | `test/tools/mutate.mjs`以`orig.replace(a, b)`植入,`b`內之`$&`、`$'`等會被當取代樣式而靜默植入非預期之碼;另無法成對植入兩處(「互為備援之檢查成對拿掉即紅」須自改跑器).建議改以函數取代,清單項支援多組錨點 | `node_modules/w-dwdata-source/test/tools/mutate.mjs`之`runSuite`前之取代行;本套件本輪之M32 |
| 2026-12-04 | 自有套件 | wsemi(`date2dayTZ`、`date2strTZ`、`datems2strTZ`) | 收數字字串並視為epoch毫秒;原以`new Date(字串)`解析日期字串之使用端改用後,`'2026'`靜默得1969-12-31而非拋錯.建議於JSDoc加此範例與提醒 | wsemi 1.9.98 `src/_instant.mjs`;本套件`unit-release` L17、`src/etClock.mjs`之邊界檢查 |
| 2026-12-04 | 全域技能 | role-coder-for-validate(Step 6〈改為嚴格〉或換函數庫之漏做掃描) | 換成失敗回`null`／`''`之函數庫函數時,逐一盤點失敗值之下游:`new Date(null)`得1970年、`Number('')`得0、`null >= 1`為false而落進預設分支,皆不拋錯.建議列為掃描項 | 本套件本輪:公布時刻若不驗`null`得1970年;假日集合含`''`使順延迴圈懸置;不是存在之日被當週末 |
| 2026-12-30 | 自有套件 | w-dwdata-source | #14 `runRead`對資料根目錄之檢查以內部名稱回報(`invalid ctx.root: …`);以位置參數收資料夾之讀取入口若不自檢,使用端看到之名稱對不上任何參數.建議`runRead`之說明寫明「入口須先以自己之參數名檢測」,或讓`ctx`可給顯示用之名稱 | 底層1.0.26 `src/units.mjs`之`chkRoot`;本套件`api-entrances` E10 |
| 2026-12-30 | 全域技能 | role-coder-for-validate(Step 3第5點〈改相依後驗下游〉) | #15 升相依時只比對passing與pending兩數,看不出「文件描述之相依行為已過時」:本套件之帳本與README寫今年整年消失計入`nPending`,底層早已改為記異常,而測試沒有該格故全綠.建議加一句:本套件文件內描述相依行為之各句,於升相依後逐句以實跑核對 | 本套件帳本CF-UNIT、README〈Behaviour〉之更正;`api-save` V20 |
| 2027-01-01 | 處置 | wsemi | 承2026-12-04「`date2dayTZ`、`date2strTZ`、`datems2strTZ`收數字字串並視為epoch毫秒」列:`date2dayTZ`於1.9.135對數字字串已回`''`(其餘二者未測);本套件之註解、帳本、經驗已更正,型別判定因該函數仍收`Date`而保留 | 已安裝之wsemi 1.9.135以28個輸入實測;`unit-release` L17 |
| 2027-01-01 | 處置 | w-dwdata-source | 承2026-12-30 #14:底層已讓`ctx`可給顯示用之名稱`rootName`並於說明寫明入口須先自檢或給此名稱(晚於1.0.27之版本);本套件`readCot`已給`rootName: 'fdData'`,並維持入口之自檢 | 本套件`src/cot.mjs`;`api-entrances` E13 |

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

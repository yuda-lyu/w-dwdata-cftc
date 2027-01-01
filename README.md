# w-dwdata-cftc
A download tool for the Commitments of Traders (COT) reports of the CFTC.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-cftc.svg?style=flat)](https://npmjs.org/package/w-dwdata-cftc) 
[![license](https://img.shields.io/npm/l/w-dwdata-cftc.svg?style=flat)](https://npmjs.org/package/w-dwdata-cftc) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-cftc.svg)](https://npmjs.org/package/w-dwdata-cftc) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-cftc.svg)](https://npmjs.org/package/w-dwdata-cftc) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-cftc.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-cftc)

## 定位
CFTC交易人持倉報告(COT)之下載、落檔與續抓工具

## 何時用 / 不適用
- 適用:下載金融期貨之交易人持倉(TFF 分類),例如芝商所比特幣與以太幣期貨(`downloadCot`;市場代號可由 `listMarkets` 查得).
- 適用:把某市場之持倉報告以每年一個單位存檔並定時續抓(`saveCot`、`syncCot`、`readCot`).
- 適用:回測須依公布日對位時,估算各報告日之公布日與公布時刻(`getRelease`;下載與讀取之各列亦帶 `releaseDate`、`releaseAt`).
- 不適用:Legacy 與 Disaggregated 分類之報告;本套件只收 TFF 之兩個資料集.
- 不適用:需要確切公布時刻之場合;公布日為依公布規則之估算,非預期之休館、停擺與補發無法估得.
- 不適用:臺灣期貨交易所之期貨行情與法人交易,請用 `w-dwdata-twexch`.

## API 一覽
<!-- wpt:api:start files=WDwdataCftc.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDwdataCftc |  | 建立美國商品期貨交易委員會(CFTC)「交易人持倉報告」(Commitments of Traders，COT)之下載、存檔、同步與讀取之函數：金融期貨之機構分類持倉(TFF：總未平倉，及交易商、資產管理機構、槓桿基金、其他申報者、未申報者之多單、空單、價差單，另含增減、占比、交易人數與集中度)，例如芝商所(CME)比特幣與以太幣期貨。 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-dwdata-cftc
```

Node.js `^20.16.0 || >=22.3.0`(與依賴之 wsemi 之 `engines` 一致;需內建之 `fetch` 與含完整 ICU 之 `Intl`,官方發行版皆有)。執行期依賴:`wsemi`、`w-dwdata-source`(家族共用底層:請求、重試、節制、單位存檔與補抓、同步、選項之讀取)。

#### Example:
```alias
import WDwdataCftc from 'w-dwdata-cftc'

async function test() {

    //wdd
    let wdd = WDwdataCftc()

    //找市場(契約代碼): 芝商所之比特幣、以太幣期貨
    let ms = await wdd.listMarkets({ like: 'BITCOIN' })
    // => [..., { code: '133741', market: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE', dateFrom: '2018-04-10', dateTo: '2026-11-24', n: 451 }, ...](依代號排序)

    //下載期間內之持倉報告(date為報告日, releaseDate為估算之公布日)
    let rows = await wdd.downloadCot('133741', '2026-07-01', '2026-07-31')
    console.log(rows[0].date, rows[0].openInterest, rows[0].levMoneyLong, rows[0].levMoneyShort, rows[0].releaseDate)
    // => 2026-07-07 18832 4406 11123 2026-07-10

    //存至./data/cme_btc/cftc/tff/133741/<年>.body.gz(每年一個單位), 之後每次補抓缺少或損壞之年、重取開放中之年(見Behaviour)
    let r = await wdd.saveCot('cme_btc', '133741', { dayStart: '2018-01-01' })
    console.log(r.status, r.failed, r.missing)
    let saved = await wdd.readCot('./data', 'cme_btc', '133741')

    //每6小時同步一次
    let p = wdd.syncCot('cme_btc', '133741', { useShowLog: true })
    p.run()

}
test()
```

## 用法
以本機假伺服器代替來源(經 `opt.endpoint`),離線可跑;實際使用時不給 `endpoint`,即向 CFTC 之公開 API 請求(需連網).

```alias
import http from 'http'
import WDwdataCftc from 'w-dwdata-cftc/src/WDwdataCftc.mjs'

//假伺服器之一列(示意, 只給部分欄位)
let row = {
    id: '260707133741F',
    report_date_as_yyyy_mm_dd: '2026-07-07T00:00:00.000',
    cftc_contract_market_code: '133741',
    market_and_exchange_names: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE',
    open_interest_all: '18832',
    lev_money_positions_long: '4406',
    lev_money_positions_short: '11123',
}
let srv = http.createServer((req, res) => {
    let q = new URL(req.url, 'http://127.0.0.1').searchParams
    let isCount = q.get('$select').startsWith('date_extract_y(') //套件先查各年之列數, 再查各列
    res.end(JSON.stringify(isCount ? [{ y: '2026', n: '1' }] : [row]))
})
await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
let endpoint = `http://127.0.0.1:${srv.address().port}/`

let wdd = WDwdataCftc()

//估算公布日(不連網)
console.log(wdd.getRelease('2026-07-07'))
// => { releaseDate: '2026-07-10', releaseAt: '2026-07-10T19:30:00.000Z' }

//下載期間內之各列
let rows = await wdd.downloadCot('133741', '2026-07-01', '2026-07-31', { endpoint })
console.log(rows[0].date, rows[0].openInterest, rows[0].levMoneyLong, rows[0].levMoneyShort, rows[0].releaseDate)
// => 2026-07-07 18832 4406 11123 2026-07-10

srv.close()
```

## 報告日與公布日(回測必讀)

各列之 `date` 是**報告日**(部位之日,as-of date),通常為週二(週二為聯邦假日時為週一,實測 BTC 451 週中 446 週為週二、5 週為週一)。**資料於其後之週五美東時間 15:30 才公布**(CFTC 公布日程:「The Commitments of Traders reports are released at 3:30 p.m. Eastern time. ... usually released on Friday ... Federal holidays may delay release by one or two days」)。以報告日當作可取得之時刻會讓回測用到未來之資訊,須以公布日對位。

- 來源之公開資料集**沒有公布日欄位**。本套件提供兩項資訊,各列皆帶:
    - `releaseDate`、`releaseAt`:依 CFTC 之公布規則**估算**(`getRelease(date)` 同)。`releaseDate` 為美東日期,`releaseAt` 為 UTC 之 ISO 字串(`2026-11-30T20:30:00.000Z` 為美東 15:30)。規則:報告日當週之週五;該週週三至週五每有一個美國聯邦假日即順延一個營業日(週一與週二之假日不順延)。以 CFTC 2026 年公布日程之 52 個公布日核對,全數相符。
    - `createdAt`、`updatedAt`:Socrata 之**列級系統欄位**(`:created_at`、`:updated_at`),即該列被寫入來源資料庫之時刻,為**實際上傳時刻**。
- **`createdAt` 並非每列皆可當公布時刻**(以芝商所比特幣與以太幣期貨實測,2026-12-02):
    - 報告日 2022-09-06 以前之列(BTC 231 列、ETH 75 列),`createdAt` 全為同一時刻 `2022-09-13T14:16:09.004Z`(資料集整批載入),不是公布時刻,這些列以 `releaseAt` 為準。判斷方式:同一市場有多個報告日之 `createdAt` 完全相同者,即為整批載入(正常之公布每次只上傳一個報告日)。
    - 其後之 220 週中,199 週之 `createdAt` 在 `releaseAt` 之後 3 小時內;其餘 21 週**晚於估算**,成因皆見於 CFTC 之 Historical Special Announcements(2026-12-03 讀取):2023-01-31 ~ 03-14 之 7 週(ION 資安事件致資料延誤,其後依序補發)、2025-01-07(國喪休館,改於 2025-01-13 公布)、2025-09-30 ~ 12-23 之 13 週(2025-10-01 ~ 11-12 政府停擺,其後依序補發)。這類非預期之延後無法由規則估得。
- 建議之對位(保守;不早於估算,亦不早於實際上傳):`availableAt = (該列非整批載入) ? max(releaseAt, createdAt) : releaseAt`。只用規則估算者,在上述 21 週會早於實際可取得之時刻;整批載入前之期間另有 2018-12 ~ 2019-01 之政府停擺等延後(公告見同頁),規則亦無法估得。
- 更新:來源偶有事後修訂,以 `updatedAt` 與 `saveCot` 回傳之 `changed` 察覺(`opt.refetchRecent` 重取最近之年)。

## Datasets

來源為 CFTC 之公開報告([Public Reporting Environment](https://publicreporting.cftc.gov),Socrata API,不需金鑰)。CFTC 網站政策:政府資訊屬公共領域,可自由散布與複製,惟請於使用時註明出自 CFTC。`opt.dataset` 選資料集(2026-12-02 實查,兩者各 90 欄、欄位相同):

| `opt.dataset` | 資料集 | 代號 | 說明 |
|---|---|---|---|
| `'tff'`(預設) | TFF - Futures Only | `gpe5-46if` | 金融期貨之機構分類(交易商、資產管理、槓桿基金、其他申報者)之持倉,只含期貨;2006-06-13 起、149 個契約 |
| `'tffCombined'` | TFF - Combined | `yw9f-hn96` | 同上,期貨與選擇權合併 |

CME 之比特幣與以太幣期貨、E-mini 標普 500、E-mini 那斯達克 100、VIX 期貨、十年期公債期貨等金融期貨皆歸於 TFF。**未收**:Legacy(`6dca-aqww`、`jun7-fc8e`,133 欄,以 commercial/non-commercial 分類)與 Disaggregated(`72hh-3qpy`、`kh3c-gbw2`,194 欄),其欄位不同。

市場以 **CFTC 契約代碼**(6 個英數字或加號,如 `133741`)指定;`downloadCot` 亦接受市場名稱(`market_and_exchange_names`,逐字)。常用:

| 契約代碼 | 市場名稱 | 起 |
|---|---|---|
| `133741` | BITCOIN - CHICAGO MERCANTILE EXCHANGE(5 BTC) | 2018-04-10 |
| `133742` | MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE | 2021-05-04 |
| `146021` | ETHER CASH SETTLED - CHICAGO MERCANTILE EXCHANGE | 2021-04-06 |
| `146022` | MICRO ETHER  - CHICAGO MERCANTILE EXCHANGE(名稱含兩個空白) | 2021-12-14 |

注意:同一契約代碼之市場名稱可因交易所改名而變(例:`133LM1` 於 2025-07-22 起由 `Nano Bitcoin  - LMX LABS LLC` 改為 `Nano Bitcoin  - COINBASE DERIVATIVES, LLC`),以名稱指定只取到其中一段,故存檔、讀取與同步只收契約代碼。`listMarkets` 列出代號與各名稱之期間。

## API

| 函數 | 作用 | 回傳 |
|---|---|---|
| `downloadCot(market, dateStart, dateEnd, opt)` | 下載報告日於期間內(含)之各列(不存檔);`dateEnd` 未給為取至最新 | Promise:各列之陣列(依報告日遞增;期間內無資料為 `[]`);市場不存在(各年之列數為空)、任一請求重試後仍失敗或回應不合格為 `undefined`(不回傳部分結果) |
| `saveCot(name, code, opt)` | 以每年一個單位存檔;補抓缺少、損壞之年,重取開放中之年 | Promise:w-dwdata-source 之結果物件(見下) |
| `syncCot(name, code, opt)` | 每 `opt.timeSyncInterval` 毫秒執行一輪 `saveCot`;前一輪未結束時略過該輪 | `{ run, stop }`(見〈Behaviour〉之同步) |
| `readCot(fdData, name, code, opt)` | 讀取已存之各列(不連網、不寫檔;非同步逐檔讀取) | Promise:各列之陣列(依報告日遞增);資料夾不存在為 `[]`;`dayStart`、`dayEnd` 範圍內之年單位不合格(含只剩本體、表頭遺失者)時 reject `invalid data file: must be a complete file written by the save function (save again to fetch it), report[tff/133741] unit[2025]` |
| `listMarkets(opt)` | 列出資料集內之市場(契約代碼、名稱、首末報告日、列數) | Promise:`[{ code, market, dateFrom, dateTo, n }]`;失敗,或市場數達到 `opt.limit`(可能被截斷)時為 `undefined` |
| `getRelease(date)` | 估算報告日之公布日與公布時刻(見上) | `{ releaseDate, releaseAt }`;日期不合格(含週末、1986 年以前、晚於 9999-12-24)時拋錯 |

### saveCot 之結果物件

`{ status, stopped, kind, httpStatus, attempts, halted, haltedKeys, haltedSources, datasets, fd, nSaved, nMarked, nSkipped, nUnchanged, nPending, first, last, added, changed, failed, missing, shrunk, notInResponse, unavailable }`(單位鍵為年,如 `'2025'`):

- `status`:`'failed'`(有失敗之年或列舉失敗)、`'anomaly'`(無失敗而有 `notInResponse`)、`'saved'`(有寫檔)、`'upToDate'`。
- `first`、`last`:本輪寫入資料之年中最早與最晚者;沒有者為 `null`(只寫記號之年不計)。
- `added`、`changed`:`[{ source: 'cftc', report: 'tff/133741', unit, n }]`,`n` 為新增或值改變之報告日數。
- `failed`:`[{ source, report, unit, kind, httpStatus, attempts, request }]`;`kind` 為 `'marketNotFound'`(代號於此資料集無任何列,`unit` 為 `null`)、`'invalid'`(該年之回應不完整、無從核對或逐列檢核不合格,不寫)、`'unrepaired'`(已存之檔不合格〔損壞、只剩本體或表頭、雜湊或端點不符;不論本體可否解析〕而本輪來源無該年之資料,原檔不動)、請求層之分類(`'httpError'`、`'rateLimited'`、`'badRequest'`、`'notFound'`、`'network'`、`'timeout'`、`'invalidResponse'`、`'notRequested'` 等)。`request` 為該失敗所屬請求之序號(該次呼叫內自 1 起;重試共用一號,停抓而未送出之 `notRequested` 亦占一號;一個查詢供數年而失敗時各年帶同一序號),非單一請求所致者(如列數不符、`marketNotFound`)為 `null`。
- 只更新表頭者(見〈Behaviour〉之補抓)計入 `nUnchanged`,整輪之 `status` 可為 `'upToDate'`。
- `missing`:`[{ dataset: 'cot', unit }]`,過去之年回空而記為待重驗者(`opt.recheckMissing` 重驗)。
- `notInResponse`:`[{ source, report, unit, n }]`,已存之報告日不在新回應者(保留舊列,不自動刪除);整年自來源消失者(含今年)亦同,`n` 為該年已存之報告日數。
- `fd` 與 `haltedKeys` 含路徑與主機,勿整份印入紀錄。

### 列(row)

數值欄一律為有限之數值;來源未給、空字串、無法轉換或超出可表示之範圍者為 `null`(不補值)。文字欄含控制字元(指 U+0000 ~ U+001F 與 U+007F)之列為不合格;其他字元(含 U+0080 ~ U+009F)照收並保留。各列另帶 `releaseDate`、`releaseAt`(讀取時計算,不存檔)。

| 欄 | 來源欄 | 意義 |
|---|---|---|
| `date` | `report_date_as_yyyy_mm_dd` | **報告日** `YYYY-MM-DD`(部位之日) |
| `code` | `cftc_contract_market_code` | 契約代碼 |
| `market` | `market_and_exchange_names` | 市場名稱(逐字,不去空白) |
| `id` | `id` | 來源之列識別(如 `260707133741F`) |
| `week`、`contractName`、`exchange`、`region`、`commodityCode`、`commodityName`、`units`、`subgroupCode`、`commodity`、`subgroup`、`group`、`scope` | `yyyy_report_week_ww`、`contract_market_name`、`cftc_market_code`、`cftc_region_code`、`cftc_commodity_code`、`commodity_name`、`contract_units`、`cftc_subgroup_code`、`commodity`、`commodity_subgroup_name`、`commodity_group_name`、`futonly_or_combined` | 文字欄(去首尾空白:來源之 `cftc_market_code` 有 `CME` 與 `CME ` 兩種寫法,`cftc_commodity_code` 有 `133 `) |
| `createdAt`、`updatedAt` | `:created_at`、`:updated_at` | 列級系統欄位(ISO 8601 UTC;日期或時分秒不存在者為 `null`),見〈報告日與公布日〉 |
| `openInterest` | `open_interest_all` | 總未平倉 |
| `dealerLong`、`dealerShort`、`dealerSpread` | `dealer_positions_*` | 交易商之多單、空單、價差單 |
| `assetMgrLong`、`assetMgrShort`、`assetMgrSpread` | `asset_mgr_positions_*` | 資產管理機構 |
| `levMoneyLong`、`levMoneyShort`、`levMoneySpread` | `lev_money_positions_*` | 槓桿基金 |
| `otherReptLong`、`otherReptShort`、`otherReptSpread` | `other_rept_positions_*` | 其他申報者 |
| `totReptLong`、`totReptShort` | `tot_rept_positions_*` | 申報者合計 |
| `nonReptLong`、`nonReptShort` | `nonrept_positions_*` | 未申報者(小額部位) |
| `change*`(17 欄) | `change_in_*` | 上述各欄(含 `openInterest`)較前一報告週之增減 |
| `pct*`(17 欄) | `pct_of_oi_*`、`pct_of_open_interest_all` | 各欄占總未平倉之百分比(如 35.7) |
| `tradersTotal`、`tradersDealerLong` 等(15 欄) | `traders_*` | 交易人數;**人數過少之欄來源不給(遮蔽),為 `null`** |
| `concGross4Long`、`concGross8Short`、`concNet4Long` 等(8 欄) | `conc_*` | 前 4 / 8 大交易人之集中度(%) |
| `releaseDate`、`releaseAt` | (估算) | 見〈報告日與公布日〉 |

### Arguments

| 引數 | 須為 |
|---|---|
| `market`(`downloadCot`) | 6 個英數字或加號之契約代碼(不分大小寫),或含 ` - ` 之市場名稱(逐字,至多 200 字元,不含控制字元〔U+0000 ~ U+001F 與 U+007F〕) |
| `code`(`saveCot`、`syncCot`、`readCot`) | 6 個英數字或加號之契約代碼 |
| `dateStart`、`dateEnd`(`downloadCot`) | 有效之 `YYYY-MM-DD`;`dateEnd` 未給(`undefined`、`null`)為取至最新,給了不得早於 `dateStart` |
| `name` | 單一資料夾名(儲存路徑之一段;wsemi `chkPath` 之 segment 規則) |
| `fdData`(`readCot`) | 非空字串、不含 NUL,路徑本身與其任一段不為純空白(含全形空白等) |
| `date`(`getRelease`) | `YYYY-MM-DD`,週一至週五,1986-01-01 ~ 9999-12-24 |

引數無效、`opt` 給了而非一般物件、會連網之函數給了 `opt.proxy`,或下表標「拒絕」之選項無效者,於任何請求、建夾、寫檔**之前**拒絕:回傳 Promise 之函數為 reject,`syncCot`(未啟動計時器)與 `getRelease` 同步拋錯。訊息之格式為 `invalid <名稱>: must ...`,不帶傳入之值。

### Options

`undefined` 與 `null` 視為未給;整數類之選項亦接受數字字串。選項之讀取一律經 w-dwdata-source(家族對輸入參數檢測規格之單一實作)。

| 選項 | 預設 | 適用 | 意義 | 給了而無效 |
|---|---|---|---|---|
| `dataset` | `'tff'` | 全部(`getRelease` 除外) | 資料集(`'tff'`、`'tffCombined'`) | 拒絕(決定資料口徑) |
| `endpoint` | `'https://publicreporting.cftc.gov/'` | 會連網者 | 來源之網址(`http` 或 `https`,不含帳密、查詢字串、`#` 與空白;其後接 `resource/<資料集代號>.json`) | 拒絕(決定資料來源) |
| `fdData` | `'./data'` | `saveCot`、`syncCot` | 儲存之根資料夾(非空字串、不含 NUL、路徑本身與其任一段不為純空白〔含全形空白等〕;於 Windows 另不收任一段為不含副檔名之保留裝置名〔如 `con`、`nul`〕或以點、空白結尾者) | 拒絕(決定寫入位置);訊息如 `invalid opt.fdData: must be a non-blank string`、`invalid opt.fdData: must not contain a blank path segment`、`invalid opt.fdData: must not contain a name that is reserved on Windows or ends with a dot or space` |
| `dayStart`、`dayEnd` | 市場最早之年、今年 | `saveCot`、`syncCot`、`readCot` | 存檔:取其所在之年(存完整之年);讀取:依報告日裁切(含) | 拒絕;`dayEnd` 早於 `dayStart` 亦拒絕 |
| `refetchDays`、`refetchRecent`、`recheckMissing` | `[]`、0、`false` | `saveCot`、`syncCot` | 強制重取指定日期所在之年、最近 N 個年;重驗記為 `unconfirmed` 之年 | 拒絕 |
| `like` | 不篩選 | `listMarkets` | 市場名稱之子字串(不分大小寫;只收英數字、空格、`.`、`&`、`-`,至多 64 字元) | 拒絕 |
| `limit` | 5000 | 會連網者 | 每頁筆數(100 ~ 50000);於 `listMarkets` 為市場數之上限,須大於符合之市場數(達到者視為可能被截斷,回傳 `undefined`) | 改用預設 |
| `timeGrace` | 5184000000(60 日) | `saveCot`、`syncCot` | 某年最後一份報告之估算公布時刻後,該年仍每輪重取之毫秒數(涵蓋補發與修訂;非負整數,至多 `Number.MAX_SAFE_INTEGER`) | 改用預設 |
| `timeRequestGap` | 1000 | 會連網者 | 同一主機兩次送出之最短間隔毫秒數(起始到起始;同一行程內跨呼叫共用) | 改用預設 |
| `retryTimes`、`timeRetry`、`timeRetryMax` | 3、1000、60000 | 同上 | 重試次數;第 i 次重試前等 `timeRetry × 3^(i-1)`(不超過 `timeRetryMax`);429/503 之 `Retry-After` 依之 | 改用預設 |
| `timeRequest` | 60000 | 同上 | 單一請求之逾時(毫秒,至多 300000) | 改用預設 |
| `netFailTimes` | 3 | 同上 | 同一主機連續連線失敗幾次即本輪停抓 | 改用預設 |
| `userAgent` | 不送 | 同上 | User-Agent | 改用預設 |
| `timeSyncInterval` | 21600000 | `syncCot` | 各輪之間隔毫秒數(預設 6 小時) | 改用預設 |
| `onTrace` | 無 | 會連網者 | 觀察回調:`syncRun`、`syncDone`、`syncSkip`(`syncCot`),及 w-dwdata-source 之 `unit`(`state` 如 `saved`、`skipped`、`refreshed`、`failed`)、`halt` 與請求之事件(不含網址與主機);其拋錯被忽略 | 改用預設 |
| `useShowLog` | `false` | 會連網者 | 印出進度(不含網址、查詢與路徑) | 改用預設 |
| `debug`、`funLog` | `false`、`console.warn` | 全部 | 「改用預設」之選項被預設取代時輸出警告(不印傳入之值) | 非恰為 `true` 即不警告 |

`opt.proxy` 不支援:會連網之函數(`downloadCot`、`saveCot`、`syncCot`、`listMarkets`)給了即拒絕;`readCot` 不連網,不讀此選項。請求以 Node 內建之 `fetch` 送出,代理為行程層級之設定(`NODE_USE_ENV_PROXY=1` 與 `HTTPS_PROXY`)。

### Behaviour

- **請求**:`GET <endpoint>resource/<資料集代號>.json`,只送 `Accept: application/json` 標頭,不帶任何金鑰或使用端之資訊。每輪(及每次下載)先以一個查詢取該市場各年之列數(`$select=date_extract_y(report_date_as_yyyy_mm_dd) as y,count(*) as n`、`$group=y`),再以各列之查詢(`$select=:*,*`、市場與報告日起訖、依報告日與識別遞增、`$limit`)取須取之年;相鄰之須取之年以一個查詢取得。
- **重試、節制與停抓**(w-dwdata-source):5xx、逾時、連線錯誤、403、429 重試(429/503 依 `Retry-After`);400(查詢有誤)、404(資料集不存在)不重試,紀錄帶 Socrata 之錯誤代碼(如 `query.compiler.malformed`,經遮罩與截斷);429 之 `Retry-After` 超過 `timeRetryMax`,或 429/403/形狀不合之回應重試用盡,即停抓同主機(冷卻跨輪有效)。紀錄不印網址、查詢與路徑。
- **單位與檔案**:每年一個單位,`<fdData>/<name>/cftc/<資料集>/<代號>/<年>.body.gz`(本體:該年各列之來源原值〔本套件取用之 92 個鍵〕依報告日遞增之 JSON,gzip)與 `.head.json`(表頭:來源、報表、單位、狀態、端點、大小、SHA-256);代號之 `+` 於資料夾名換為 `_`。先寫本體後寫表頭,皆原子寫入;寫前驗新本體;新舊本體位元組相同不寫。
- **補抓**:每輪列出應有之年(市場最早之年或 `dayStart` 之年,至今年或 `dayEnd` 之年);缺少、只剩其一、損壞、雜湊或端點不符之年重取(中間之年亦然),已存且合格之年略過;**開放中之年**每輪重取。某年之界線為「其最後一份報告之估算公布時刻 + `timeGrace`」,界線之前為開放中;已存之檔取得於界線之前者,界線之後仍為開放中,使界線內存過而其後未再執行者仍會補上最後幾週——重取之內容不變者只更新表頭(`unit` 事件之 `state` 為 `refreshed`),其後略過。開放中之年若發現來源刪了某週(`notInResponse`),該年不算確認完成:之後(含界線之後)仍每輪重取並回報,至依下條處置;表頭遺失而補回時發現者亦同。
- **提交**:以報告日為鍵與既有之年合併:同日以新值為準(值改變計入 `changed`),新日計入 `added`,已存而不在新回應之日保留並記入 `notInResponse`(`status` 為 `'anomaly'`),**不自動刪除**;確認來源已刪除某週時,刪除該年之兩檔後再存即以來源為準。
- **完整性**:某年之回應列數少於各年之列數之查詢所示(回應不完整),有列而各年之列數之查詢無該年(無從核對;缺值不當成零),或逐列檢核不合格(缺必要欄、格式不符、報告日超出請求或倒退、代號或名稱不符、同一報告日兩列、跨頁之同一識別內容不同),該年記入 `failed`(`kind` 為 `'invalid'`)且不寫、不覆蓋既有之年;多年之查詢遇逐列不合格者改為逐年重取,不合格只及於所在之年;其他年照常處理,下輪再取失敗之年。
- **空回應**:代號於資料集無任何列為 `failed`(`'marketNotFound'`);市場期間內某過去之年無列者寫記號 `unconfirmed` 並記入 `missing`(其後略過,`recheckMissing` 重驗;取得於界線之前之記號於界線之後確認一次);今年尚無存檔而來源亦無列者不寫(計入 `nPending`)。已存之檔合格而來源整年無該年之資料者(含今年)保留舊檔、記入 `notInResponse`,`status` 為 `'anomaly'`。已存之檔不合格(本體損壞、只剩本體或表頭、雜湊或端點不符;不論本體可否解析)而來源無該年之資料者不寫記號、不動原檔,記入 `failed`(`'unrepaired'`;讀取仍拒絕)。確認可棄者刪除該年之兩檔。
- **並行**:同一行程內同一資料夾之存檔依序執行(以資料夾之實際位置判定,Windows 之大小寫不同者視為同一資料夾);跨行程之寫者須由使用端保證唯一。
- **同步**(`syncCot`):`run()` 立即執行一輪並重新起算間隔;`stop()` 後進行中之輪於下一個請求或單位前停止,其後不再呼叫 `onTrace`。於 `syncDone` 之回調內呼叫 `run()` 者立即開新一輪(無條件呼叫者會連續執行不停,須自行加條件);`stop()` 之後、前一輪尚未結束時再 `run()` 者,新一輪於前一輪結束後立即開始,兩輪不並行。
- **市場一覽**(`listMarkets`):單一請求。市場數達到 `opt.limit` 者只送一次、不重試、不停抓同主機,紀錄為 `kind[badRequest] … code[limit]` 並寫明 `opt.limit` 太小;改給較大之 `limit`,或以 `opt.like` 縮小範圍。

### Known limitations

- 公布日為估算(見〈報告日與公布日〉);非預期之休館、停擺與補發無法預知。
- 界線之後已取得過之年不再重取:來源事後修訂較早之年者,以 `opt.refetchRecent`、`opt.refetchDays` 重取。
- 完整性之核對靠先後兩個查詢(各年之列數、各列):兩者之間來源才新增某年之首筆者(如年初首次公布之時),該年該輪為 `'invalid'`(下載為 `undefined`),下輪即成。
- 應有之年自各年之列數查詢所見之最早年起:來源若整年移除最早之年,該年之舊檔保留而不再重取、亦不回報。
- 來源未公告匿名請求之頻率限額,亦未提供 `ratelimit` 標頭(2026-12-02 實測);預設相鄰請求相隔 1 秒,未支援 Socrata 之 `X-App-Token`。
- 依市場名稱下載時,同一報告日只能有一列(同名之多個代號同日者為不合格);請改用契約代碼。
- 提交以報告日為鍵:來源若改某列之報告日而識別不變(實測之識別含報告日,未見),合併後之年單位不合格,該年記為 `mergeError` 並保留舊檔;確認後刪除該年之兩檔再存。
- 頁之形狀不合格(非 JSON 陣列、`downloadCot` 與存檔之一頁超過 `limit` 筆、項非物件,及 `listMarkets` 之項缺必要欄或格式不符)視為端點異常,重試用盡即停抓同主機(冷卻期間同行程之其他市場亦不送出)。
- 只收 TFF 兩個資料集(Legacy 與 Disaggregated 之欄位不同,未收)。
- 對公開端點之連網核對不在 `npm test` 內;請執行 `node test/tools/liveNetwork.mjs [download|save|markets|byName|paged|combined|rename] [--no-retry]`(以套件根為工作目錄)。

## Test

```alias
npm test
```

只連本機假伺服器(w-dwdata-source 之 `test/tools/fakeServer.mjs`,`listen(0)`),非本機之連線一律擋下並於各檔結束時斷言 0 次。

| 檔 | 案數 | 內容 |
|---|---|---|
| `unit-release` | 19 | 公布日之估算(2026 年公布日程 52 個公布日、聯邦假日、220 週實際上傳時刻之核對、依規則逐日推算之參考解、跨年與閏年之邊界、9999 年末與無效輸入、1900 與 1986 年之下限)、某年最後一份報告、美東時鐘(界外、缺時區資料、不依執行環境之時區) |
| `unit-datasets` | 16 | 資料集、90 欄之對應、真實列之解析、數值與時刻之界外值、控制字元之範圍、本體之往返與檢核、市場之指定、代號之資料夾名 |
| `unit-adapter` | 7 | 鉤子之契約(w-dwdata-source 之 `checkAdapterContract`)、年鍵、開放中之年(含已存之取得時刻)、空回應之分類、各年列數之列舉、相鄰之年一請求與其取得時刻、計數缺值、逐列不合之請求序號 |
| `api-save` | 26 | 首存、續存、G1 補回、G2 空回應、不合格之舊檔不覆寫、G3 單年失敗不停、G13 不刪舊列、H1 不完整不當成功、分頁、代號不存在、重取、`+` 代號與 `tffCombined`、並行、同步、真實回應之往返、界線之後之確認重取(注入之牆鐘)、今年整年自來源消失、只剩本體之年、不同寫法之同一資料夾、同步之重新開始 |
| `api-download` | 14 | 請求之內容、資料集、市場名稱、起迄、無資料與市場不存在、分頁、overflow/duplicate/idConflict、5xx、400/404、形狀與逐列不合格、連線中斷、429 停抓、執行參數、進度紀錄 |
| `api-entrances` | 13 | 各入口之參數檢測(先於連網與建夾、訊息不帶值)、資料根目錄之純空白與 Windows 不可用之名稱、opt 本身、嚴格鍵、只讀自有屬性、執行參數之預設與警告、`getRelease`、`timeGrace` 之預設與範圍 |
| `api-markets` | 8 | 市場一覽之請求、`like`、回傳、無符合、不合格之回應、HTTP 之分類、市場數達到 `limit` 者只送一次而不停抓 |

## Breaking changes

### 晚於 1.0.24 之版本

- **`readCot` 之資料根目錄由底層拒絕時,訊息之名稱改為 `fdData`**(隨 `w-dwdata-source` 1.0.28):只見於 `fdData` 為相對路徑而工作目錄含純空白之路徑段者,改前為 `invalid ctx.root: must not contain a blank path segment`,改後為 `invalid fdData: …`。怎麼改:比對該訊息者改用新字串;其餘不須改動。

### 晚於 1.0.23 之版本

- **`listMarkets` 之市場數達到 `opt.limit` 者只送一次、不停抓**:改前,視為回應不合格而重試至用盡,並停抓同主機 10 分鐘(其間同行程之下載與存檔皆不送出);改後只送一次,回傳照舊為 `undefined`,紀錄由 `kind[invalidResponse]` 改為 `kind[badRequest] … code[limit]` 並寫明 `opt.limit` 太小,同主機之其後請求照送。怎麼改:給較大之 `limit` 或以 `like` 縮小範圍;比對紀錄文字者改用新字串。
- **超出可表示範圍之數值為 `null`**:改前,十進位寫法而轉換後不是有限數者(如 400 位之整數)為 `Infinity`;改後為 `null`。怎麼改:不須改動。
- **`createdAt`、`updatedAt` 之日期或時分秒不存在者為 `null`**(如 `2026-02-30T00:00:00Z`):改前只檢查寫法而原樣回傳。怎麼改:不須改動;存檔保存來源之原值,既有之存檔不須重取。
- **資料根目錄拒絕純空白與含純空白路徑段者**(`saveCot`、`syncCot` 之 `opt.fdData` 與 `readCot` 之 `fdData`;如 `'  '`、`'./data/ /x'`):改前照收;改後於連網與建夾之前拒絕,訊息為 `invalid opt.fdData: must be a non-blank string` 或 `… must not contain a blank path segment`(`readCot` 者名稱為 `fdData`)。怎麼改:給不含純空白路徑段之路徑;既有資料存於此類資料夾者先改名。
- **`opt.fdData` 於 Windows 另拒絕保留裝置名與以點、空白結尾之段**(`saveCot`、`syncCot`):改前完成下載後才以 `saveError` 失敗;改後於連網與建夾之前拒絕,訊息為 `invalid opt.fdData: must not contain a name that is reserved on Windows or ends with a dot or space`。怎麼改:改用其他資料夾名;以 `saveError` 判斷此情形者改為接住錯誤。
- **`name` 拒絕只含全形空白等之名稱**:改前只拒半形空白;改後一律為 `invalid name: must be a non-blank string`(半形空白者之訊息亦改為此句)。怎麼改:給含文字之名稱;比對訊息者改用新字串。
- **已存之檔不合格而來源無該年之資料者,一律記為 `unrepaired`**:改前,只缺表頭等而本體仍可解析者記入 `notInResponse`,`status` 為 `'anomaly'`;改後記入 `failed`(`kind` 為 `'unrepaired'`),`status` 為 `'failed'`。原檔照舊不動。怎麼改:依 `notInResponse` 判斷此情形者改看 `failed` 之 `kind`;確認可棄者刪除該年之兩檔。
- **補回表頭時發現來源少了已存之週者,其後各輪仍重取並回報**:改前只回報一次,已過界線之年其後略過;改後每輪記入 `notInResponse`(`status` 為 `'anomaly'`),至來源補齊或使用者處置。怎麼改:確認來源已刪除該週者,刪除該年之兩檔後再存。
- **於 `syncDone` 之回調內呼叫 `run()` 者立即開新一輪**(`syncCot`):改前被當成前一輪未結束而略過,須等整個間隔。怎麼改:為避開此事而延後呼叫者可直接呼叫;於回調內無條件呼叫者會連續執行不停,須自行加條件。
- **`stop()` 之後、前一輪未結束時再 `run()` 者,於其結束後立即開新一輪**(`syncCot`):改前送出 `syncSkip` 並等整個間隔;改後不送 `syncSkip`。怎麼改:以 `syncSkip` 判斷此情形者改看其後之 `syncRun`。
- **停止更早生效**(`syncCot`):一輪開始之前(含 `syncRun` 之回調內)即 `stop()` 者不執行該輪;於 `attempt` 事件之回調內停止者,該次請求不送出、不計入 `attempts`。改前皆照常執行一次。怎麼改:不須改動。
- **警告與紀錄**:`opt.onTrace` 給了而不是函數者,於 `opt.debug` 為 `true` 時印出警告(改前無提示);冷卻中而未送出之紀錄,同一次執行、同一主機至多印一列(改前每個請求各一列)。怎麼改:以紀錄之列數計算者改用 `failed`。
- **`opt.refetchDays` 之元素以存取器提供者拒絕**(`saveCot`、`syncCot`):改前讀取其值;改後不讀取,訊息如 `invalid opt.refetchDays[0]: must be a readable value`。怎麼改:給一般之陣列。

同一行程內以不同寫法(如 Windows 之大小寫不同)指向同一資料夾之存檔,自此依序執行;使用端不須改動。

### 晚於 1.0.4 之版本

星期與美東時鐘改用 `wsemi`(需 `^1.9.98`)。六個公開函數之回傳不變(與 1.0.4 以 1986-01-01 ~ 9999-12-31 逐日對拍,`getRelease` 之回傳與錯誤訊息無差異)。唯一之公開差異:執行環境缺美東時區資料(官方發行版之 Node 皆含)時,`getRelease` 與未給 `dateEnd` 之 `downloadCot` 由 `Intl` 之 `RangeError` 改拋固定訊息 `can not get the offset of America/New_York`、`can not get the date of America/New_York`。

只深層匯入內部模組(`w-dwdata-cftc/src/...`,非公開介面)者另受影響:

- `src/dates.mjs` 不再匯出 `toMs`、`fromMs`、`weekday`(改用 `wsemi` 之 `getDayOfWeek` 等);`src/etClock.mjs` 不再匯出 `etOffsetAt`,改匯出 `etMsOf(t)`(美東牆鐘時間之毫秒)。
- `src/release.mjs`:`releaseDateOf` 遇 `null`、數字、物件等非字串回 `''`(原拋 `TypeError`);`isBusinessDay` 遇不是存在之日者為 `false`,`isHoliday` 遇年份部分非數字之字串為 `false`(原拋 `RangeError`);西曆 0 ~ 99 年之假日、最後一份報告與公布日改依正確之星期(原以 19xx 年推算),`releaseDateOf('0000-01-01')` 回 `''`(該週週五在 0000 年之前)。
- `etClock.dayOf(ms)` 只收數字:其他型別、不是時刻之值或年份超出 0000 ~ 9999 者拋 `can not get the date of America/New_York`(原拋 `RangeError`、回非標準寫法之字串,字串與 `null` 原會被解讀為時刻),西曆 0 ~ 99 年回四位年份;`etClock.midnightOf(day)` 於 1883-11-18(含)以前依紐約之地方平時回傳毫秒(原拋錯)。
- `src/cotAdapter.mjs` 之 `withRelease`:列之 `date` 不是存在之日者一律拋錯(原視進位後之星期而拋錯或給 `null`;經本套件之下載、存檔與讀取者不受影響,其列已先檢核)。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-cftc/global.html).

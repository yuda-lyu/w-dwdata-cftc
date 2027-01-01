import path from 'path'
import { runSave, runDownload, runRead, createSync, createRequester, checkName, showId, showCode } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { DATASETS, parseMarket } from './datasets.mjs'
import { buildUrl, marketsQuery, classifyMarkets, classifyStatus, LIMIT_CODE } from './query.mjs'
import { makeCotAdapter, SOURCE, DATASET } from './cotAdapter.mjs'
import { etClock } from './etClock.mjs'
import { readSaveSettings, readNetSettings, readReadSettings, checkCode, checkFdData, checkDates } from './opts.mjs'


//下載、存檔、讀取、同步與市場一覽之入口(內部使用; 單一擁有者): 補抓、提交、同步與請求之政策皆由w-dwdata-source之單位迴圈負責, 本檔只讀取參數並交出鉤子


//settingsOf, runSave之設定
let settingsOf = (st, name) => ({
    root: path.resolve(st.fdData, name),
    endpoints: { [SOURCE]: st.endpoint },
    from: st.dayStart,
    to: st.dayEnd,
    ...st.rf,
    run: st.run,
})


/**
 * 下載指定市場於期間內之持倉報告(不存檔)。先以一個請求取該市場各年之列數，再以一個查詢(依報告日分頁)取期間所在之各年，依起迄裁切。
 * 參數之處置(dspec〈輸入參數之檢測機制〉)：market、dateStart為一般參數(必給，無效即reject)；dateEnd未給(undefined、null)為取至最新，給了而無效或早於dateStart即reject；opt.dataset、opt.endpoint給了而無效即reject，opt.proxy給了即reject；執行參數無效改用預設。皆先於任何連網。
 *
 * @async
 * @function downloadCot
 * @param {String} market - 市場：CFTC契約代碼(6個英數字或加號，如'133741'為芝商所比特幣期貨)，或市場名稱market_and_exchange_names(逐字，如'BITCOIN - CHICAGO MERCANTILE EXCHANGE'；至多200字元，不含控制字元U+0000～U+001F與U+007F；同一報告日只能有一列)
 * @param {String} dateStart - 起日(含，報告日)'YYYY-MM-DD'
 * @param {String} [dateEnd=null] - 迄日(含，報告日)'YYYY-MM-DD'，未給為取至最新
 * @param {Object} [opt={}] - 設定參數(見saveCot之opt.dataset、opt.endpoint、opt.limit與執行參數)
 * @returns {Promise} resolve回傳各列之陣列(依報告日遞增；欄位見README；期間內無資料為空陣列)；市場不存在(各年之列數為空)、任一請求重試後仍失敗或回應不合格時resolve為undefined(不回傳部分結果；紀錄印出失敗之種類)
 */
let downloadCot = async (market, dateStart, dateEnd, opt) => {
    let sel = parseMarket(market, true)
    let dt = checkDates(dateStart, dateEnd)
    let st = readNetSettings('downloadCot', opt, false)
    let ds = DATASETS[st.dataset]
    let adapter = makeCotAdapter(ds, sel, st.limit)
    let to = dt.dateEnd !== null ? dt.dateEnd : etClock.dayOf(Date.now()) //起日晚於今日(美東)且未給迄日者, 依起迄裁切後必為空陣列
    let r = await runDownload(adapter, { endpoint: st.endpoint, from: dt.dateStart, to, dataset: DATASET, run: st.run })
    if (!r.ok) {
        console.log(`can not download cot ${ds.key} ${sel.kind === 'code' ? `code[${showId(sel.code)}]` : 'market'}`, `kind[${showId(r.kind)}]`)
        return undefined
    }
    return r.rows
}


/**
 * 下載並儲存一個市場之持倉報告(每年一個單位，可續抓、補抓)。經w-dwdata-source之單位迴圈：每輪先以一個請求取該市場各年之列數，列出應有之年(市場最早之年或opt.dayStart之年起，至今年或opt.dayEnd之年)；已存且合格之年略過(中間之年檔缺少、損壞或寫到一半者重取)，開放中之年每輪重取——某年之最後一份報告之估算公布時刻加opt.timeGrace(界線)之前為開放中；已存之檔取得於界線之前者，界線之後仍確認重取(內容不變只更新表頭)；相鄰之須取之年以一個查詢取得；新回應以報告日為鍵與舊檔合併(同日以新值為準並計入changed，舊有而新回應沒有之報告日保留並記入notInResponse，不自動刪除，其後各輪仍重取並回報)；某年失敗只該年失敗、續處理他年。
 * 回應不完整(某年之列數少於各年列數之查詢所示)、有列而各年列數之查詢無該年、逐列檢核不合格(缺必要欄、格式不符、報告日超出或倒退、代號不符、同一報告日兩列)者該年記入failed(kind為'invalid')且不寫；代號於此資料集無任何列者記入failed(kind為'marketNotFound')；已存之檔不合格(損壞、只剩本體或表頭、雜湊或端點不符；不論本體可否解析)而本輪來源無該年之資料者不覆寫，記入failed(kind為'unrepaired')；已存之檔合格而來源整年無該年之資料者(含今年)保留舊檔，記入notInResponse(status為'anomaly')。
 * 參數之處置(dspec〈輸入參數之檢測機制〉)：name、code為一般參數(必給，無效即reject)；opt給了而非一般物件即reject(V4)；opt.dataset、opt.endpoint、opt.fdData、opt.dayStart、opt.dayEnd、opt.refetchDays、opt.refetchRecent、opt.recheckMissing給了而無效即reject，opt.proxy給了即reject；執行參數(opt.limit、retryTimes、timeRetry、timeRetryMax、timeRequest、timeRequestGap、netFailTimes、timeGrace、userAgent、useShowLog、onTrace、debug、funLog)無效改用預設(opt.debug時警告)。皆先於任何連網、建夾、寫檔；訊息不帶輸入值。
 *
 * @async
 * @function saveCot
 * @param {String} name - 資料名稱分類(儲存路徑之一段)
 * @param {String} code - CFTC契約代碼(6個英數字或加號，如'133741')
 * @param {Object} [opt={}] - 設定參數
 * @param {String} [opt.dataset='tff'] - 資料集：'tff'(TFF - Futures Only，gpe5-46if)或'tffCombined'(TFF - Combined，yw9f-hn96)
 * @param {String} [opt.fdData='./data'] - 儲存的根資料夾路徑(非空字串、不含NUL、路徑本身與其任一段不為純空白〔含全形空白等〕；於Windows另不收任一段為不含副檔名之保留裝置名〔如con、nul〕或以點、空白結尾者；不合者於連網與建夾之前拒絕)；單位檔為 <fdData>/<name>/cftc/<資料集>/<代號('+'換為'_')>/<年>.body.gz 與 .head.json
 * @param {String} [opt.dayStart] - 起日'YYYY-MM-DD'(取其所在之年起；未給為市場最早之年)
 * @param {String} [opt.dayEnd] - 迄日'YYYY-MM-DD'(取至其所在之年；未給為今年)
 * @param {Array} [opt.refetchDays=[]] - 強制重取之日期(其所在之年)
 * @param {Integer} [opt.refetchRecent=0] - 強制重取最近N個年(供偵測來源之修訂)
 * @param {Boolean} [opt.recheckMissing=false] - 重驗已記為unconfirmed之年
 * @param {String} [opt.endpoint='https://publicreporting.cftc.gov/'] - 來源之網址(供本機假伺服器之測試)
 * @param {Integer} [opt.limit=5000] - 每頁筆數(100~50000)
 * @param {Integer} [opt.timeGrace=5184000000] - 某年最後一份報告之估算公布時刻後，該年仍每輪重取之毫秒數(預設60日；非負安全整數)
 * @param {Integer} [opt.timeRequestGap=1000] - 相鄰兩請求之最短間隔毫秒數
 * @param {Integer} [opt.timeRequest=60000] - 單一請求之逾時毫秒數
 * @param {Integer} [opt.retryTimes=3] - 重試次數
 * @param {Integer} [opt.timeRetry=1000] - 首次重試前之等待毫秒數(其後每次乘3)
 * @param {Integer} [opt.timeRetryMax=60000] - 重試等待之上限毫秒數
 * @param {Boolean} [opt.useShowLog=false] - 是否印出進度
 * @param {Function} [opt.onTrace] - 觀察回調(w-dwdata-source之unit、halt與請求之事件)
 * @returns {Promise} resolve回傳w-dwdata-source之結果物件 { status, stopped, kind, httpStatus, attempts, halted, haltedKeys, haltedSources, datasets, fd, nSaved, nMarked, nSkipped, nUnchanged, nPending, first, last, added, changed, failed, missing, shrunk, notInResponse, unavailable }(單位鍵為年；first與last為本輪寫入資料之年中最早與最晚者，沒有者為null；fd與haltedKeys含路徑與主機，勿整份印入紀錄)
 */
let saveCot = async (name, code, opt) => {
    let st = readSaveSettings('saveCot', name, code, opt, false)
    let adapter = makeCotAdapter(DATASETS[st.dataset], { kind: 'code', code: st.code }, st.limit)
    return runSave([{ adapter, datasets: [DATASET] }], settingsOf(st, name))
}


/**
 * 讀取已存之持倉報告(不連網、不寫檔；非同步逐檔讀取)：saveCot所存之各年，依opt.dayStart、opt.dayEnd裁切(只讀取並檢核範圍內之年檔)，各列另加公布日之估算(releaseDate、releaseAt)。
 * 參數之處置：fdData、name、code為一般參數(必給，無效即reject)；opt給了而非一般物件即reject；opt.dataset、opt.dayStart、opt.dayEnd給了而無效即reject；opt.proxy只對會連網之函數有意義，此函數不讀(給了不影響結果)。
 *
 * @async
 * @function readCot
 * @param {String} fdData - 儲存的根資料夾路徑(同saveCot之opt.fdData；非空字串、不含NUL、路徑本身與其任一段不為純空白)
 * @param {String} name - 資料名稱分類
 * @param {String} code - CFTC契約代碼
 * @param {Object} [opt={}] - 設定參數(opt.dataset、opt.dayStart、opt.dayEnd)
 * @returns {Promise} resolve回傳各列(依報告日遞增)；資料夾不存在時為空陣列；範圍內任一年檔不合格(損壞、寫到一半〔含只剩本體〕、非saveCot所寫)即reject固定訊息(含年，不含路徑；以saveCot再存即補回)
 */
let readCot = async (fdData, name, code, opt) => {
    checkFdData(fdData)
    checkName(name)
    let c = checkCode(code)
    let st = readReadSettings(opt)
    let adapter = makeCotAdapter(DATASETS[st.dataset], { kind: 'code', code: c }, 5000)
    //rootName: 底層對資料根目錄之檢測訊息以本函數之參數名回報(fdData本身合格而工作目錄含純空白之段者, 由底層拒絕); 不支援此鍵之底層版本略過它, 名稱為ctx.root
    let r = await runRead(adapter, { root: path.resolve(fdData, name), rootName: 'fdData', from: st.dayStart, to: st.dayEnd, dataset: DATASET, codes: null })
    return r.rows
}


/**
 * 建立定時同步之任務(工廠：建立時即檢測name、code、opt，無效即同步拋錯而不建立計時器，並取opt之快照)。run()先排下一輪再立即執行一輪saveCot(預設每6小時；某輪未結束時到點之下一輪略過)；stop()取消計時器，進行中之輪於下一個請求或單位前停止，其後不再呼叫opt.onTrace。於'syncDone'之回調內呼叫run()者立即開新一輪(於回調內無條件呼叫者會連續執行不停)；stop()之後、前一輪尚未結束時再run()者，新一輪於前一輪結束後立即開始，兩輪不並行。
 * 每輪之事件經opt.onTrace交出：'syncRun'(n)、'syncDone'(n、status、kind)、'syncSkip'(n)，及saveCot之unit、halt與請求之事件；某輪失敗只印固定詞彙與錯誤之種類。
 *
 * @function syncCot
 * @param {String} name - 資料名稱分類
 * @param {String} code - CFTC契約代碼
 * @param {Object} [opt={}] - 設定參數(同saveCot，另有opt.timeSyncInterval：同步間隔毫秒數，預設21600000)
 * @returns {Object} 回傳 { run, stop }
 */
let syncCot = (name, code, opt) => {
    let st = readSaveSettings('syncCot', name, code, opt, true)
    let adapter = makeCotAdapter(DATASETS[st.dataset], { kind: 'code', code: st.code }, st.limit)
    let groups = [{ adapter, datasets: [DATASET] }]
    let settings = settingsOf(st, name)
    return createSync((signal) => runSave(groups, settings, signal), { timeSyncInterval: st.run.timeSyncInterval, label: SOURCE, onTrace: st.run.onTrace })
}


/**
 * 列出資料集內之市場(單一請求)：依契約代碼與市場名稱分組，各組之首末報告日與列數。同一代號可有多個市場名稱(交易所改名，如代號133LM1先後為'Nano Bitcoin  - LMX LABS LLC'與'Nano Bitcoin  - COINBASE DERIVATIVES, LLC')。
 * 參數之處置：opt給了而非一般物件即reject；opt.dataset、opt.endpoint、opt.like給了而無效即reject，opt.proxy給了即reject；執行參數無效改用預設。
 *
 * @async
 * @function listMarkets
 * @param {Object} [opt={}] - 設定參數(opt.like為市場名稱之子字串，不分大小寫，只收英數字、空格、句點、&與連字號，如'BITCOIN'；opt.limit為市場數之上限，須大於符合之市場數；其餘同downloadCot)
 * @returns {Promise} resolve回傳 [{ code, market, dateFrom, dateTo, n }](依代號、首日遞增)；請求重試後仍失敗或回應不合格時為undefined；市場數達到opt.limit(可能被截斷)時亦為undefined——只送一次、不重試、不停抓同主機，紀錄寫明opt.limit太小
 */
let listMarkets = async (opt) => {
    let st = readNetSettings('listMarkets', opt, true)
    let ds = DATASETS[st.dataset]
    let run = st.run
    let log = null
    if (run.useShowLog) {
        log = (msg) => {
            console.log(`get ${SOURCE} markets ${msg}`)
        }
    }
    let rq = createRequester({
        source: SOURCE,
        userAgent: run.userAgent,
        timeRequest: run.timeRequest,
        classifyStatus,
        retry: { retryTimes: run.retryTimes, timeRetry: run.timeRetry, timeRetryMax: run.timeRetryMax },
        timeRequestGap: run.timeRequestGap,
        onTrace: run.onTrace,
        log,
    })
    let r = await rq.fetch({ method: 'GET', url: buildUrl(st.endpoint, ds, marketsQuery(st.like, st.limit)), headers: { Accept: 'application/json' } }, classifyMarkets(st.limit))
    if (r.kind !== 'ok') {
        let hint = r.code === LIMIT_CODE ? ' opt.limit is too small: the number of markets reached it, give a larger one (at most 50000) or narrow down by opt.like' : ''
        console.log(`can not list ${SOURCE} markets ${ds.key}`, `kind[${showId(r.kind)}] status[${r.httpStatus}] code[${showCode(r.code)}] attempts[${r.attempts}]${hint}`)
        return undefined
    }
    return r.result
}


export { downloadCot, saveCot, readCot, syncCot, listMarkets }

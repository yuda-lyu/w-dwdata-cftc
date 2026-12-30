import chkPath from 'wsemi/src/chkPath.mjs'
import isday from 'wsemi/src/isday.mjs'
import { readerOf, rejectOpt, rejectProxy, readRun, readEndpoint, readFdWrite, readDayRange, readRefetch, checkName, RUN_KEYS, SAVE_KEYS } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { isDatasetKey, parseMarket } from './datasets.mjs'
import { LIKE_RE } from './query.mjs'


//選項與參數之讀取(內部使用; 單一擁有者): 讀取一律經w-dwdata-source之opts(家族對dspec〈輸入參數之檢測機制〉之單一實作); 本檔只加本來源特有之鍵(dataset、limit、like)與各入口之預設


//PKG, 警告之前綴
let PKG = 'w-dwdata-cftc'

//ENDPOINT_DEF, 來源之網址(CFTC公開報告之Socrata API)
let ENDPOINT_DEF = 'https://publicreporting.cftc.gov/'

//DAY_MS, 一日之毫秒數
let DAY_MS = 86400000

//RUN_DEFAULTS, 執行參數之預設(本來源所給): timeRequestGap 1000(來源未公告匿名請求之限額, 實測未見限流之標頭)、timeRequest 60000(實測單一請求最長約10.7秒)、timeGrace 60日(某年最後一份報告之估算公布時刻後, 該年仍每輪重取之寬限; 實測非預期之延後最長47日)、不送User-Agent
let RUN_DEFAULTS = Object.freeze({ timeRequestGap: 1000, timeRequest: 60000, timeGrace: 60 * DAY_MS, userAgent: null })

//SYNC_DEFAULTS, 同步之預設(另加timeSyncInterval 6小時)
let SYNC_DEFAULTS = Object.freeze({ ...RUN_DEFAULTS, timeSyncInterval: 6 * 3600 * 1000 })

//NET_KEYS, 連網而不存檔之入口之嚴格鍵與本來源特有之執行參數
let NET_KEYS = ['proxy', 'endpoint', 'dataset', 'limit']


//reader, 入口之讀取函數(預讀keys之快照)
let reader = (fn, opt, keys) => readerOf(PKG, fn, opt, keys)


/**
 * 讀取opt.dataset(決定資料口徑，嚴格鍵；dspec〈輸入參數之檢測機制〉§11第656行)：未給為'tff'；給了而非'tff'或'tffCombined'即拋'invalid opt.dataset: must be one of 'tff', 'tffCombined''。
 *
 * @function readDataset
 * @param {Function} rd - readerOf之回傳
 * @returns {String} 回傳資料集之鍵
 */
let readDataset = (rd) => rd.strict('dataset', 'tff', isDatasetKey, 'one of \'tff\', \'tffCombined\'')


/**
 * 讀取opt.limit(每頁筆數，於listMarkets為市場數之上限；執行參數；K3)：100~50000之整數(接受數字字串)，未給或無效改用5000(opt.debug時警告)。
 *
 * @function readLimit
 * @param {Function} rd - readerOf之回傳
 * @returns {Integer} 回傳每頁筆數
 */
let readLimit = (rd) => rd.int('limit', 5000, { use: 'count', min: 100, max: 50000 }, 'an integer from 100 to 50000')


/**
 * 讀取opt.like(listMarkets之市場名稱之子字串，決定取哪些，嚴格鍵)：未給為null；給了而非1~64個英數字、空格、句點、&、連字號之字串即拋錯。
 *
 * @function readLike
 * @param {Function} rd - readerOf之回傳
 * @returns {String|null} 回傳子字串或null
 */
let readLike = (rd) => rd.strict('like', null, (v) => typeof v === 'string' && LIKE_RE.test(v), 'a string of 1 to 64 letters, digits, spaces, periods, ampersands and hyphens')


/**
 * 檢測一般參數之契約代碼(必給；K2)：6個英數字或加號(轉大寫)，無效即拋'invalid code: must be a 6-character CFTC contract market code'。
 *
 * @function checkCode
 * @param {*} code - 契約代碼
 * @returns {String} 回傳契約代碼(大寫)
 */
let checkCode = (code) => parseMarket(code, false).code


/**
 * 檢測readCot之根資料夾(一般參數，必給；K2)：非空字串、不含NUL，且路徑本身與其任一段不為純空白(含全形空白等)(wsemi之chkPath之nonBlank)，無效即拋其固定訊息(不帶輸入值)。只供讀取，故不檢Windows之保留裝置名與結尾之點、空白(寫入之opt.fdData由w-dwdata-source之readFdWrite檢測)。
 *
 * @function checkFdData
 * @param {*} fdData - 根資料夾路徑
 */
let checkFdData = (fdData) => {
    let msg = chkPath(fdData, 'fdData', { nonBlank: true })
    if (msg !== '') {
        throw new Error(msg)
    }
}


/**
 * 檢測下載之起迄(一般參數；K2)：dateStart必給且為有效之'YYYY-MM-DD'；dateEnd未給(undefined、null)為不設上界，給了須為有效之日期且不早於dateStart。訊息不帶輸入值。
 *
 * @function checkDates
 * @param {*} dateStart - 起日
 * @param {*} dateEnd - 迄日
 * @returns {Object} 回傳 { dateStart, dateEnd(未給為null) }
 */
let checkDates = (dateStart, dateEnd) => {
    if (!isday(dateStart)) {
        throw new Error('invalid dateStart: must be a date string YYYY-MM-DD')
    }
    if (dateEnd === undefined || dateEnd === null) {
        return { dateStart, dateEnd: null }
    }
    if (!isday(dateEnd)) {
        throw new Error('invalid dateEnd: must be a date string YYYY-MM-DD')
    }
    if (dateEnd < dateStart) {
        throw new Error('invalid dateEnd: must be a date string YYYY-MM-DD not earlier than dateStart')
    }
    return { dateStart, dateEnd }
}


/**
 * 讀取存檔與同步之設定(先於任何連網、建夾、寫檔)：opt本身(V4)、opt.proxy(拒收)、name、code、opt.dataset、opt.endpoint、opt.fdData、opt.dayStart與opt.dayEnd、opt.refetchDays、opt.refetchRecent、opt.recheckMissing(嚴格鍵)與執行參數(無效改用預設)。
 *
 * @function readSaveSettings
 * @param {String} fn - 入口之函數名
 * @param {*} name - 資料名稱
 * @param {*} code - 契約代碼
 * @param {*} opt - 設定參數
 * @param {Boolean} sync - 是否為同步之入口(讀timeSyncInterval)
 * @returns {Object} 回傳 { code, ds, endpoint, fdData, dayStart, dayEnd, rf, limit, run }
 */
let readSaveSettings = (fn, name, code, opt, sync) => {
    let rd = reader(fn, opt, [...SAVE_KEYS, ...RUN_KEYS, 'dataset', 'limit'])
    rejectOpt(rd)
    rejectProxy(rd)
    checkName(name)
    let c = checkCode(code)
    let dataset = readDataset(rd)
    let endpoint = readEndpoint(rd, ENDPOINT_DEF)
    let fdData = readFdWrite(rd)
    let { dayStart, dayEnd } = readDayRange(rd)
    let rf = readRefetch(rd)
    let limit = readLimit(rd)
    let run = readRun(rd, sync ? SYNC_DEFAULTS : RUN_DEFAULTS)
    return { code: c, dataset, endpoint, fdData, dayStart, dayEnd, rf, limit, run }
}


/**
 * 讀取連網而不存檔之入口(downloadCot、listMarkets)之設定：opt本身(V4)、opt.proxy(拒收)、opt.dataset、opt.endpoint(嚴格鍵)、opt.like(listMarkets；嚴格鍵)與執行參數。
 *
 * @function readNetSettings
 * @param {String} fn - 入口之函數名
 * @param {*} opt - 設定參數
 * @param {Boolean} withLike - 是否讀opt.like
 * @returns {Object} 回傳 { dataset, endpoint, like, limit, run }
 */
let readNetSettings = (fn, opt, withLike) => {
    let rd = reader(fn, opt, [...NET_KEYS, ...RUN_KEYS, ...(withLike ? ['like'] : [])])
    rejectOpt(rd)
    rejectProxy(rd)
    let dataset = readDataset(rd)
    let endpoint = readEndpoint(rd, ENDPOINT_DEF)
    let like = withLike ? readLike(rd) : null
    let limit = readLimit(rd)
    let run = readRun(rd, RUN_DEFAULTS)
    return { dataset, endpoint, like, limit, run }
}


/**
 * 讀取readCot之設定(不連網、不寫檔)：opt本身(V4)、opt.dataset、opt.dayStart與opt.dayEnd(嚴格鍵)。opt.proxy只對會連網之入口有意義，此處不讀。
 *
 * @function readReadSettings
 * @param {*} opt - 設定參數
 * @returns {Object} 回傳 { dataset, dayStart, dayEnd }
 */
let readReadSettings = (opt) => {
    let rd = reader('readCot', opt, ['dataset', 'dayStart', 'dayEnd', 'debug', 'funLog'])
    rejectOpt(rd)
    let dataset = readDataset(rd)
    let { dayStart, dayEnd } = readDayRange(rd)
    return { dataset, dayStart, dayEnd }
}


export { PKG, ENDPOINT_DEF, RUN_DEFAULTS, SYNC_DEFAULTS, readDataset, readLimit, readLike, checkCode, checkFdData, checkDates, readSaveSettings, readNetSettings, readReadSettings }

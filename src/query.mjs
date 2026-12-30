import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import isday from 'wsemi/src/isday.mjs'


//查詢之組成與回應之分類(內部使用; 單一擁有者): Socrata之SoQL查詢('$select'、'$where'、'$group'、'$order'、'$limit')之組成, 及各種回應交w-dwdata-source之請求端之分類函數(classify)
//來源之錯誤形狀(2026-12-02實查): 無符合之列為HTTP 200之'[]'; SoQL語法錯為HTTP 400 { code: 'query.compiler.malformed', error: true, message, data }; 資料集不存在為HTTP 404 { code: 'dataset.missing' }


//sqlStr, SoQL之字串常值(單引號重複一次)
let sqlStr = (s) => `'${s.replace(/'/g, '\'\'')}'`

//dayLit, 報告日之SoQL常值(來源之欄為'YYYY-MM-DDT00:00:00.000'之日期時間)
let dayLit = (d) => sqlStr(`${d}T00:00:00.000`)

//selCond, 市場之條件: 代號或市場名稱(逐字)
let selCond = (sel) => (sel.kind === 'code' ? `cftc_contract_market_code=${sqlStr(sel.code)}` : `market_and_exchange_names=${sqlStr(sel.name)}`)


/**
 * 請求之網址(內部使用)：<endpoint>resource/<資料集代號>.json?<查詢>；查詢之鍵為'$select'等(不編碼)，值經encodeURIComponent。
 *
 * @function buildUrl
 * @param {String} endpoint - 來源之網址(w-dwdata-source之toEndpoint之結果，結尾為'/')
 * @param {Object} ds - 資料集之描述(DATASETS之一項)
 * @param {Object} query - 查詢
 * @returns {String} 回傳網址
 */
let buildUrl = (endpoint, ds, query) => {
    let qs = Object.keys(query).map((k) => `${k}=${encodeURIComponent(query[k])}`).join('&')
    return `${endpoint}resource/${ds.id}.json?${qs}`
}


/**
 * 各年之列數之查詢(內部使用)：依報告日之年分組，取各年之列數。
 *
 * @function yearsQuery
 * @param {Object} sel - 市場之指定
 * @param {Integer} limit - 筆數上限
 * @returns {Object} 回傳查詢
 */
let yearsQuery = (sel, limit) => ({
    $select: 'date_extract_y(report_date_as_yyyy_mm_dd) as y,count(*) as n',
    $where: selCond(sel),
    $group: 'y',
    $order: 'y',
    $limit: String(limit),
})


/**
 * 各列之查詢(內部使用)：全部欄位加列級系統欄位(':created_at'、':updated_at'等)，市場與報告日起訖(皆含)，依報告日(再依識別)遞增。
 *
 * @function rowsQuery
 * @param {Object} sel - 市場之指定
 * @param {String} from - 起日(含)
 * @param {String} to - 迄日(含)
 * @param {Integer} limit - 每頁筆數
 * @returns {Object} 回傳查詢
 */
let rowsQuery = (sel, from, to, limit) => ({
    $select: ':*,*',
    $where: `${selCond(sel)} AND report_date_as_yyyy_mm_dd >= ${dayLit(from)} AND report_date_as_yyyy_mm_dd <= ${dayLit(to)}`,
    $order: 'report_date_as_yyyy_mm_dd ASC,id ASC',
    $limit: String(limit),
})


//LIKE_RE, listMarkets之opt.like可用之字元(英數字、空格、句點、&、連字號; 不含SoQL之萬用字元%與_與引號)
let LIKE_RE = /^[A-Za-z0-9 .&-]{1,64}$/


/**
 * 市場一覽之查詢(內部使用)：依契約代碼與市場名稱分組，取首末報告日與列數。
 *
 * @function marketsQuery
 * @param {String|null} like - 市場名稱之子字串(不分大小寫)，null為全部
 * @param {Integer} limit - 筆數上限
 * @returns {Object} 回傳查詢
 */
let marketsQuery = (like, limit) => {
    let q = {
        $select: 'cftc_contract_market_code,market_and_exchange_names,min(report_date_as_yyyy_mm_dd) as d0,max(report_date_as_yyyy_mm_dd) as d1,count(*) as n',
    }
    if (like !== null) {
        q.$where = `upper(market_and_exchange_names) like ${sqlStr(`%${like.toUpperCase()}%`)}`
    }
    q.$group = 'cftc_contract_market_code,market_and_exchange_names'
    q.$order = 'cftc_contract_market_code,d0'
    q.$limit = String(limit)
    return q
}


//parseJson, Buffer轉JSON(失敗回傳undefined)
let parseJson = (buf) => {
    try {
        return JSON.parse(buf.toString('utf8'))
    }
    catch (err) {
        return undefined
    }
}

//bad, 不合格之回應(重試; 用盡由底層停抓同鍵)
let bad = (code) => ({ kind: 'invalidResponse', retry: true, code })

//LIMIT_CODE, 市場一覽之筆數達到opt.limit者之分類代碼(kind為'badRequest')
let LIMIT_CODE = 'limit'


/**
 * 各年之列數之回應之分類(內部使用)：須為陣列且筆數小於limit(等於即可能被截斷)、各項之y為4位數之年且不重複、n為正整數字串；合格回傳 { kind: 'ok', result: Map(年 → 列數) }，否則'invalidResponse'(重試)。空陣列合格(市場不存在，由listUnits判定)。
 *
 * @function classifyYears
 * @param {Integer} limit - 筆數上限
 * @returns {Function} 回傳(body) => 分類
 */
let classifyYears = (limit) => (body) => {
    let j = parseJson(body)
    if (!Array.isArray(j) || j.length >= limit) {
        return bad('years')
    }
    let m = new Map()
    for (let x of j) {
        if (!isPlainObj(x) || typeof x.y !== 'string' || !/^\d{4}$/.test(x.y) || typeof x.n !== 'string' || !/^[1-9]\d{0,8}$/.test(x.n) || m.has(x.y)) {
            return bad('years')
        }
        m.set(x.y, Number(x.n))
    }
    return { kind: 'ok', result: m }
}


/**
 * 各列之一頁之回應之分類(內部使用)：只驗形狀——須為陣列、筆數不超過limit、各項為一般物件；合格回傳 { kind: 'ok', result: 陣列 }，否則'invalidResponse'(重試)。各列之內容由取得端逐列檢核(不合格者只使該年失敗，不重試、不停抓)。
 *
 * @function classifyRows
 * @param {Integer} limit - 每頁筆數
 * @returns {Function} 回傳(body) => 分類
 */
let classifyRows = (limit) => (body) => {
    let j = parseJson(body)
    if (!Array.isArray(j) || j.length > limit || !j.every(isPlainObj)) {
        return bad('rows')
    }
    return { kind: 'ok', result: j }
}


//dayOfStamp, 來源之'YYYY-MM-DDT00:00:00.000'(或帶其他時刻)之日期部分; 不合回傳null
let dayOfStamp = (v) => {
    let m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T/.exec(v) : null
    return m !== null && isday(m[1]) ? m[1] : null
}


/**
 * 市場一覽之回應之分類(內部使用)：須為陣列、各項之代號為6個英數字或加號、市場名稱為非空字串、d0與d1為報告日、n為正整數字串，不合者為'invalidResponse'(重試)；各項皆合而筆數達到limit者(可能被截斷)為 { kind: 'badRequest', code: 'limit' }——limit為使用端所給，重試亦必相同，故只送一次、不停抓同主機；其餘回傳 { kind: 'ok', result: [{ code, market, dateFrom, dateTo, n }] }。
 *
 * @function classifyMarkets
 * @param {Integer} limit - 筆數上限
 * @returns {Function} 回傳(body) => 分類
 */
let classifyMarkets = (limit) => (body) => {
    let j = parseJson(body)
    if (!Array.isArray(j)) {
        return bad('markets')
    }
    let out = []
    for (let x of j) {
        let ok = isPlainObj(x) && typeof x.cftc_contract_market_code === 'string' && /^[0-9A-Za-z+]{6}$/.test(x.cftc_contract_market_code.trim()) && typeof x.market_and_exchange_names === 'string' && x.market_and_exchange_names.trim() !== '' && typeof x.n === 'string' && /^[1-9]\d{0,8}$/.test(x.n)
        let d0 = ok ? dayOfStamp(x.d0) : null
        let d1 = ok ? dayOfStamp(x.d1) : null
        if (!ok || d0 === null || d1 === null) {
            return bad('markets')
        }
        out.push({ code: x.cftc_contract_market_code.trim().toUpperCase(), market: x.market_and_exchange_names, dateFrom: d0, dateTo: d1, n: Number(x.n) })
    }
    if (j.length >= limit) {
        return { kind: 'badRequest', code: LIMIT_CODE }
    }
    return { kind: 'ok', result: out }
}


/**
 * 狀態碼之分類(內部使用；鉤子classifyStatus)：HTTP 400、404而本體為Socrata之錯誤物件者，取其code(如'query.compiler.malformed'、'dataset.missing')為分類之代碼(紀錄經w-dwdata-source之showCode遮罩與截斷)；其餘回傳null(交通用之HTTP分類)。
 *
 * @function classifyStatus
 * @param {Integer} status - HTTP狀態碼
 * @param {Object} headers - 回應之標頭
 * @param {Buffer} body - 本體
 * @returns {Object|null} 回傳分類或null
 */
let classifyStatus = (status, headers, body) => {
    if (status !== 400 && status !== 404) {
        return null
    }
    let j = Buffer.isBuffer(body) ? parseJson(body) : undefined
    if (!isPlainObj(j) || typeof j.code !== 'string') {
        return null
    }
    return { kind: status === 404 ? 'notFound' : 'badRequest', retry: false, code: j.code }
}


export { sqlStr, buildUrl, yearsQuery, rowsQuery, LIKE_RE, LIMIT_CODE, marketsQuery, classifyYears, classifyRows, classifyMarkets, classifyStatus }

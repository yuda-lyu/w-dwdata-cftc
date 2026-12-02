import fs from 'fs'
import path from 'path'


//模擬來源(測試用): 本機假伺服器(w-dwdata-source之test/tools/fakeServer.mjs)之route, 依請求之路徑(資料集代號)與SoQL查詢($select、$where、$group、$limit)回應——各年之列數(date_extract_y分組)、市場一覽(代號與名稱分組)、各列(市場與報告日起訖, 依報告日遞增, 至多$limit列)
//合成之列: 值由代號與報告日決定且逐列相異(看值即知其代號與日; 版本改變時openInterest改變), 含Socrata之':id'與':version'(本套件不取)
//真實夾具(test/fixtures/, 取自2026-12-02對公開端點之實查, 為來源之原始JSON回應): raw_133741_*(芝商所比特幣期貨4週)、raw_133LM1_*(Nano Bitcoin, 市場名稱含逗號與雙空白)、raw_146022_*(微型以太幣, 名稱含雙空白、部分欄位被遮蔽)、columns_tff.txt(資料集之90欄)、created_133741_*(各週之:created_at)


let FIX = path.resolve(import.meta.dirname, '../fixtures')
let fx = (name) => fs.readFileSync(path.join(FIX, name), 'utf8')
let fxJson = (name) => JSON.parse(fx(name))


//DATASET_IDS, 模擬來源之資料集代號
let DATASET_IDS = ['gpe5-46if', 'yw9f-hn96']

//UNIVERSE, 模擬來源之市場(代號與名稱)
let UNIVERSE = {
    '133741': 'BITCOIN - CHICAGO MERCANTILE EXCHANGE',
    '146021': 'ETHER CASH SETTLED - CHICAGO MERCANTILE EXCHANGE',
    '12460+': 'DJIA Consolidated - CHICAGO BOARD OF TRADE',
}


//tuesdays, 自from起每週二至to(含)之報告日
let tuesdays = (from, to) => {
    let out = []
    let t = Date.parse(`${from}T00:00:00Z`)
    let e = Date.parse(`${to}T00:00:00Z`)
    for (; t <= e; t += 7 * 86400000) {
        out.push(new Date(t).toISOString().slice(0, 10))
    }
    return out
}


//seed, 代號與日期之雜湊(整數)
let seed = (code, date) => {
    let h = 0
    for (let ch of `${code}${date}`) {
        h = (h * 31 + ch.charCodeAt(0)) % 1000003
    }
    return h
}


//truth, 某代號某報告日(某版本)之真值(逐列相異; 版本改變時openInterest改變)
let truth = (code, date, ver = 1) => {
    let h = seed(code, date)
    return { openInterest: 10000 + (h % 5000) * 10 + ver, dealerLong: 1000 + (h % 700), dealerShort: 900 + (h % 600), levMoneyLong: 2000 + (h % 900), levMoneyShort: 3000 + (h % 800), tradersTotal: 50 + (h % 40) }
}


//rawRow, 模擬來源之一列(JSON物件, 值皆為字串; 交易所代號依雜湊為'CME'或'CME '以模擬來源之尾端空白; 被遮蔽之欄不給鍵)
let rawRow = (code, date, ver = 1) => {
    let t = truth(code, date, ver)
    let h = seed(code, date)
    let ymd = date.slice(2).replace(/-/g, '')
    return {
        ':id': `row-${h}`,
        ':created_at': `${date}T20:30:0${ver % 10}.000Z`,
        ':updated_at': `${date}T20:30:0${ver % 10}.000Z`,
        ':version': `rv-${h}-${ver}`,
        'id': `${ymd}${code}F`,
        'market_and_exchange_names': UNIVERSE[code],
        'report_date_as_yyyy_mm_dd': `${date}T00:00:00.000`,
        'yyyy_report_week_ww': `${date.slice(0, 4)} Report Week 1`,
        'contract_market_name': 'BITCOIN',
        'cftc_contract_market_code': code,
        'cftc_market_code': h % 2 === 0 ? 'CME' : 'CME ',
        'open_interest_all': String(t.openInterest),
        'dealer_positions_long_all': String(t.dealerLong),
        'dealer_positions_short_all': String(t.dealerShort),
        'lev_money_positions_long': String(t.levMoneyLong),
        'lev_money_positions_short': String(t.levMoneyShort),
        'traders_tot_all': String(t.tradersTotal),
        'pct_of_open_interest_all': '100.0',
        'futonly_or_combined': 'FutOnly',
    }
}


//json, 以JSON本體回應(HTTP 200)
let json = (data, status = 200) => ({ status, headers: { 'content-type': 'application/json;charset=utf-8' }, body: JSON.stringify(data) })

//socErr, Socrata之錯誤回應(JSON { code, error, message, data })
let socErr = (status, code, headers = {}) => ({ status, headers: { 'content-type': 'application/json;charset=utf-8', ...headers }, body: JSON.stringify({ code, error: true, message: 'x', data: {} }) })


//kindOf, 請求之種類: 'years'(各年之列數)、'markets'(市場一覽)、'rows'(各列)
let kindOf = (rq) => {
    let s = rq.query.get('$select') || ''
    if (s.startsWith('date_extract_y(')) {
        return 'years'
    }
    if ((rq.query.get('$group') || '').startsWith('cftc_contract_market_code')) {
        return 'markets'
    }
    return 'rows'
}


/**
 * 模擬來源之route(交createFakeServer)。st：{ codes(有之代號，預設133741與146021)、dates(報告日，預設2024-01-02起每週二至2026-11-24)、ver(版本，數字或(code, date)=>數字，預設1)、rows(rq, rows)=>rows(改寫各列之回應)、years(rq, arr)=>arr(改寫各年之列數之回應)、over(rq, kind)=>回應或undefined(整個覆寫)、log(各請求之 { kind, where, limit })}；st可於測試中途改寫。
 *
 * @function socrata
 * @param {Object} [st={}] - 模擬設定(可變)
 * @returns {Function} 回傳route(rq) => 回應
 */
let socrata = (st = {}) => (rq) => {
    st.log = st.log || []
    let m = /^\/resource\/([a-z0-9]{4}-[a-z0-9]{4})\.json$/.exec(rq.path)
    if (m === null || !DATASET_IDS.includes(m[1])) {
        return socErr(404, 'dataset.missing')
    }
    let kind = kindOf(rq)
    let w = rq.query.get('$where') || ''
    let limit = Number(rq.query.get('$limit'))
    st.log.push({ kind, where: w, limit, ds: m[1], method: rq.method, keys: [...rq.query.keys()], headers: rq.headers })
    if (st.over) {
        let o = st.over(rq, kind)
        if (o !== undefined) {
            return o
        }
    }
    let codes = st.codes || ['133741', '146021']
    let dates = st.dates || tuesdays('2024-01-02', '2026-11-24')
    let mc = /cftc_contract_market_code='([^']*)'/.exec(w)
    let mn = /market_and_exchange_names='((?:[^']|'')*)'/.exec(w)
    let sel = codes
    if (mc) {
        sel = codes.filter((c) => c === mc[1])
    }
    else if (mn) {
        let nm = mn[1].replace(/''/g, '\'')
        sel = codes.filter((c) => UNIVERSE[c] === nm)
    }
    let verOf = (c, d) => (typeof st.ver === 'function' ? st.ver(c, d) : (st.ver || 1))
    if (kind === 'years') {
        let cnt = new Map()
        for (let d of sel.length > 0 ? dates : []) {
            let y = d.slice(0, 4)
            cnt.set(y, (cnt.get(y) || 0) + sel.length)
        }
        let arr = [...cnt.keys()].sort().map((y) => ({ y, n: String(cnt.get(y)) }))
        if (st.years) {
            arr = st.years(rq, arr)
        }
        return json(arr)
    }
    if (kind === 'markets') {
        let arr = codes.map((c) => ({ cftc_contract_market_code: c, market_and_exchange_names: UNIVERSE[c], d0: `${dates[0]}T00:00:00.000`, d1: `${dates[dates.length - 1]}T00:00:00.000`, n: String(dates.length) }))
        return json(arr)
    }
    let mf = /report_date_as_yyyy_mm_dd >= '(\d{4}-\d{2}-\d{2})T00:00:00\.000'/.exec(w)
    let mt = /report_date_as_yyyy_mm_dd <= '(\d{4}-\d{2}-\d{2})T00:00:00\.000'/.exec(w)
    let from = mf ? mf[1] : '0000-01-01'
    let to = mt ? mt[1] : '9999-12-31'
    let rows = []
    for (let d of dates) {
        if (d < from || d > to) {
            continue
        }
        for (let c of sel) {
            rows.push(rawRow(c, d, verOf(c, d)))
        }
    }
    if (st.rows) {
        rows = st.rows(rq, rows)
    }
    return json(rows.slice(0, limit))
}


export { fx, fxJson, DATASET_IDS, UNIVERSE, tuesdays, truth, rawRow, json, socErr, kindOf, socrata }
export default socrata

import assert from 'assert'
import fs from 'fs'
import path from 'path'
import WDwdataCftc from '../../src/WDwdataCftc.mjs'
import { rawToRow } from '../../src/datasets.mjs'
import { fxJson } from './socrata.mjs'


//對公開端點之連網核對(手動執行, 不在npm test內; 須以套件根為工作目錄): node test/tools/liveNetwork.mjs [項目...] [--no-retry]
//項目: download(2個請求)、save(4個請求)、markets(1個請求)、byName(2個請求)、paged(4個請求)、combined(2個請求)、rename(2個請求); 未給為全部(約17個請求)
//相鄰請求至少相隔3.5秒(opt.timeRequestGap; 經w-dwdata-source之節制, 同一行程內跨呼叫有效); 請求只含市場、報告日起訖與Accept標頭, 不帶任何使用端之資訊
//全部通過離開碼0, 任一項失敗離開碼1; 暫存於test/_tmp/live(結束時清除)


let GAP = 3500
let nReq = 0
let fetch0 = globalThis.fetch
globalThis.fetch = (...a) => {
    nReq++ //計數實際送出之請求(含重試)
    return fetch0(...a)
}
let wdd = WDwdataCftc()
let ROOT = path.resolve('./test/_tmp/live')
fs.rmSync(ROOT, { recursive: true, force: true })
let args = process.argv.slice(2)
let want = args.filter((a) => !a.startsWith('--'))
let noRetry = args.includes('--no-retry') //不重試(須嚴格控制請求數時)
let on = (k) => want.length === 0 || want.includes(k)
let results = []
let t = async (key, name, fn) => {
    if (!on(key)) {
        return
    }
    try {
        await fn()
        results.push([name, true, ''])
        console.log(`PASS ${key}: ${name}`)
    }
    catch (err) {
        results.push([name, false, err.message])
        console.log(`FAIL ${key}: ${name}: ${err.message}`)
    }
}
let BTC = '133741'
let opt = (o = {}) => ({ timeRequestGap: GAP, ...(noRetry ? { retryTimes: 0 } : {}), ...o })
let strip = (r) => {
    let a = { ...r }
    delete a.releaseDate
    delete a.releaseAt
    return a
}


let rows = null
await t('download', 'downloadCot: 133741於2026-07之4週, 各欄與夾具(2026-12-02實查)相同; 估算之公布時刻皆不晚於來源之createdAt且相差在2小時內', async () => {
    rows = await wdd.downloadCot(BTC, '2026-07-01', '2026-07-31', opt())
    assert.ok(Array.isArray(rows), 'downloadCot失敗')
    let fx = fxJson('raw_133741_20260701_0731.json').map(rawToRow)
    assert.strictEqual(rows.length, 4)
    for (let i = 0; i < 4; i++) {
        assert.deepStrictEqual(strip(rows[i]), fx[i], `第${i}列`)
        let d = Date.parse(rows[i].createdAt) - Date.parse(rows[i].releaseAt)
        assert.ok(d >= 0 && d < 2 * 3600 * 1000, `${rows[i].date}: ${d}`)
    }
})

await t('save', 'saveCot: 2026年(dayStart 2026-07-01, dayEnd 2026-07-31)存一個年單位; readCot依起迄裁切後與downloadCot相同; 再存: 開放中之年重取、內容不變不寫', async () => {
    let r1 = await wdd.saveCot('live', BTC, opt({ fdData: ROOT, dayStart: '2026-07-01', dayEnd: '2026-07-31' }))
    assert.deepStrictEqual([r1.status, r1.failed.length, r1.added.map((a) => a.unit)], ['saved', 0, ['2026']])
    let saved = await wdd.readCot(ROOT, 'live', BTC, { dayStart: '2026-07-01', dayEnd: '2026-07-31' })
    if (rows !== null) {
        assert.deepStrictEqual(saved, rows)
    }
    else {
        assert.deepStrictEqual(saved.map(strip), fxJson('raw_133741_20260701_0731.json').map(rawToRow))
    }
    let r2 = await wdd.saveCot('live', BTC, opt({ fdData: ROOT, dayStart: '2026-07-01', dayEnd: '2026-07-31' }))
    assert.ok(r2.failed.length === 0 && r2.nSaved + r2.nUnchanged === 1, JSON.stringify([r2.status, r2.nSaved, r2.nUnchanged, r2.failed]))
})

await t('markets', 'listMarkets: 含芝商所比特幣期貨(133741), 首日2018-04-10, 至少451週', async () => {
    let ms = await wdd.listMarkets(opt({ like: 'bitcoin' }))
    assert.ok(Array.isArray(ms), 'listMarkets失敗')
    let m = ms.find((x) => x.code === BTC)
    assert.ok(m, '未列出133741')
    assert.strictEqual(m.market, 'BITCOIN - CHICAGO MERCANTILE EXCHANGE')
    assert.strictEqual(m.dateFrom, '2018-04-10')
    assert.ok(m.n >= 451, String(m.n))
})

await t('byName', 'downloadCot: 依市場名稱與依契約代碼之結果相同(2026-07)', async () => {
    let byName = await wdd.downloadCot('BITCOIN - CHICAGO MERCANTILE EXCHANGE', '2026-07-01', '2026-07-31', opt())
    assert.deepStrictEqual(byName.map(strip), fxJson('raw_133741_20260701_0731.json').map(rawToRow))
})

await t('paged', '分頁: limit 100之全史與預設之全史逐值相同, 依報告日遞增無重複, 至少451週', async () => {
    let paged = await wdd.downloadCot(BTC, '2018-01-01', undefined, opt({ limit: 100 }))
    let whole = await wdd.downloadCot(BTC, '2018-01-01', undefined, opt())
    assert.ok(paged.length >= 451)
    assert.deepStrictEqual(paged, whole)
    let ds = paged.map((r) => r.date)
    assert.deepStrictEqual(ds, [...new Set(ds)].sort())
})

await t('combined', 'tffCombined: 133741於2026-07之4週, 代號與報告日同tff', async () => {
    let rs = await wdd.downloadCot(BTC, '2026-07-01', '2026-07-31', opt({ dataset: 'tffCombined' }))
    assert.deepStrictEqual(rs.map((r) => [r.code, r.date]), fxJson('raw_133741_20260701_0731.json').map(rawToRow).map((r) => [r.code, r.date]))
})

await t('rename', '交易所改名: 133LM1於2025-07之5週有兩個市場名稱, 代號不變', async () => {
    let rs = await wdd.downloadCot('133LM1', '2025-07-01', '2025-07-31', opt())
    assert.strictEqual(rs.length, 5)
    assert.deepStrictEqual([...new Set(rs.map((r) => r.market))], ['Nano Bitcoin  - LMX LABS LLC', 'Nano Bitcoin  - COINBASE DERIVATIVES, LLC'])
})

fs.rmSync(ROOT, { recursive: true, force: true })
let bad = results.filter((r) => !r[1])
console.log(`${results.length - bad.length}/${results.length} 項通過, 請求數 ${nReq}`)
process.exit(bad.length === 0 && results.length > 0 ? 0 : 1)

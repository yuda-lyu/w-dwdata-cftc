import assert from 'assert'
import { createFakeServer } from 'w-dwdata-source/test/tools/fakeServer.mjs'
import { install, uninstall } from 'w-dwdata-source/test/tools/netGuard.mjs'
import { resetGates } from 'w-dwdata-source/test/tools/resetGates.mjs'
import { socrata, json, socErr, fxJson } from './tools/socrata.mjs'
import { listMarkets, downloadCot } from '../src/cot.mjs'


//規格: sgud/rule/rulebook.md 之 CF-MKTS(市場一覽); 原型之測試M1~M8移入(M8之參數檢測併入api-entrances之E4、E5)


describe('api-markets', function() {

    let sv = null
    let st = {}

    before(async function() {
        install()
        sv = await createFakeServer(socrata(st))
    })

    beforeEach(function() {
        for (let k of Object.keys(st)) {
            delete st[k]
        }
        st.log = []
        resetGates()
    })

    after(async function() {
        await sv.close()
        let v = uninstall()
        assert.deepStrictEqual(v, [], '不得連出本機')
    })

    let opt = (o = {}) => ({ endpoint: sv.base, timeRequestGap: 0, timeRetry: 1, timeRetryMax: 5, ...o })

    it('M1 請求之內容: GET、依契約代碼與市場名稱分組取首末報告日與列數; 未給like時不設where; 單一請求', async function() {
        let r = await listMarkets(opt())
        assert.strictEqual(r.length, 2)
        assert.strictEqual(st.log.length, 1)
        assert.deepStrictEqual(st.log[0].keys, ['$select', '$group', '$order', '$limit'])
        assert.strictEqual(st.log[0].method, 'GET')
        assert.strictEqual(st.log[0].headers.accept, 'application/json')
    })

    it('M2 opt.like: 轉大寫之子字串比對(不分大小寫); opt.dataset決定資料集', async function() {
        await listMarkets(opt({ like: 'bitcoin', dataset: 'tffCombined' }))
        assert.strictEqual(st.log[0].where, 'upper(market_and_exchange_names) like \'%BITCOIN%\'')
        assert.strictEqual(st.log[0].ds, 'yw9f-hn96')
    })

    it('M3 回傳: [{ code, market, dateFrom, dateTo, n }], 依來源之次序; n為數值, 日期為YYYY-MM-DD, 市場名稱逐字保留(雙空白、逗號); 同一代號可有多個名稱(交易所改名)', async function() {
        let nano = fxJson('raw_133LM1_20250701_0731.json')
        st.over = () => json([
            { cftc_contract_market_code: '133LM1', market_and_exchange_names: nano[0].market_and_exchange_names, d0: '2023-07-11T00:00:00.000', d1: '2025-07-15T00:00:00.000', n: '89' },
            { cftc_contract_market_code: '133LM1', market_and_exchange_names: nano[4].market_and_exchange_names, d0: '2025-07-22T00:00:00.000', d1: '2026-11-24T00:00:00.000', n: '71' },
        ])
        let r = await listMarkets(opt())
        assert.deepStrictEqual(r, [
            { code: '133LM1', market: 'Nano Bitcoin  - LMX LABS LLC', dateFrom: '2023-07-11', dateTo: '2025-07-15', n: 89 },
            { code: '133LM1', market: 'Nano Bitcoin  - COINBASE DERIVATIVES, LLC', dateFrom: '2025-07-22', dateTo: '2026-11-24', n: 71 },
        ])
    })

    it('M4 無符合者: 空陣列(不重試)', async function() {
        st.over = () => json([])
        assert.deepStrictEqual(await listMarkets(opt({ like: 'NOTHING' })), [])
        assert.strictEqual(st.log.length, 1)
    })

    let g = { cftc_contract_market_code: '133741', market_and_exchange_names: 'X - Y', d0: '2024-01-02T00:00:00.000', d1: '2026-11-24T00:00:00.000', n: '5' }

    it('M5 回應不合格(非陣列、欄位缺漏、代號不合、n不是正整數、日期不合; 筆數達opt.limit而含形狀不合之項者亦同): 重試; 用盡回傳undefined', async function() {
        let bads = [
            json({ a: 1 }),
            json([{ ...g, cftc_contract_market_code: undefined }]),
            json([{ ...g, cftc_contract_market_code: '13374' }]),
            json([{ ...g, n: '0' }]),
            json([{ ...g, n: 5 }]),
            json([{ ...g, d0: '2024-02-30T00:00:00.000' }]),
            json([{ ...g, market_and_exchange_names: ' ' }]),
            json(Array.from({ length: 100 }, (v, i) => (i === 99 ? { ...g, n: '0' } : g))),
        ]
        for (let [i, b] of bads.entries()) {
            st.log.length = 0
            st.over = () => b
            resetGates()
            assert.strictEqual(await listMarkets(opt({ retryTimes: 1, limit: 100 })), undefined, `case ${i}`)
            assert.strictEqual(st.log.length, 2, `case ${i}`)
        }
    })

    it('M6 HTTP之分類同其他入口(經w-dwdata-source之請求端): 5xx重試、400與404不重試, 失敗回傳undefined', async function() {
        let k = 0
        st.over = () => (k++ === 0 ? { status: 502, body: 'x' } : undefined)
        assert.strictEqual((await listMarkets(opt())).length, 2)
        assert.strictEqual(st.log.length, 2)
        for (let e of [socErr(400, 'query.compiler.malformed'), socErr(404, 'dataset.missing')]) {
            st.log.length = 0
            st.over = () => e
            assert.strictEqual(await listMarkets(opt()), undefined)
            assert.strictEqual(st.log.length, 1)
        }
    })

    //logsDuring, 執行fn期間console.log所印之各列(不輸出)
    let logsDuring = async (fn) => {
        let org = console.log
        let lines = []
        console.log = (...m) => lines.push(m.join(' '))
        try {
            await fn()
        }
        finally {
            console.log = org
        }
        return lines
    }

    it('M7 筆數達opt.limit(可能被截斷): 回傳undefined, 只送一次而不重試; 不停抓, 同主機之下一請求照送; 紀錄寫明是opt.limit太小', async function() {
        for (let n of [100, 101]) {
            st.log.length = 0
            resetGates()
            st.over = (rq, kind) => (kind === 'markets' ? json(Array.from({ length: n }, () => g)) : undefined)
            let evs = []
            let r = null
            let lines = await logsDuring(async () => {
                r = await listMarkets(opt({ limit: 100, onTrace: (e) => evs.push(e) }))
            })
            assert.strictEqual(r, undefined, `n ${n}`)
            assert.strictEqual(st.log.length, 1, `n ${n}`)
            assert.ok(evs.some((e) => e.type === 'attempt') && !evs.some((e) => e.type === 'halt'), `n ${n}`)
            //全文: 來源、資料集、分類, 及使用端該怎麼做; 不含傳入之值、網址與查詢
            assert.deepStrictEqual(lines, ['can not list cftc markets tff kind[badRequest] status[200] code[limit] attempts[1] opt.limit is too small: the number of markets reached it, give a larger one (at most 50000) or narrow down by opt.like'])
            //同主機之下一請求(不重設節制): 照送
            let rows = await downloadCot('133741', '2026-11-01', '2026-11-30', opt())
            assert.strictEqual(rows.length, 4, `n ${n}`)
        }
        //筆數恰少於上限一筆者為完整之回應
        st.over = () => json(Array.from({ length: 99 }, () => g))
        assert.strictEqual((await listMarkets(opt({ limit: 100 }))).length, 99)
    })

    it('M8 其他失敗之紀錄不提opt.limit; 形狀不合而重試用盡者停抓同主機(與M7之對照)', async function() {
        st.over = () => json({ a: 1 })
        let evs = []
        let lines = await logsDuring(async () => {
            await listMarkets(opt({ retryTimes: 1, onTrace: (e) => evs.push(e) }))
        })
        assert.strictEqual(st.log.length, 2)
        assert.ok(evs.some((e) => e.type === 'halt'))
        assert.strictEqual(lines.length, 1)
        assert.ok(/kind\[invalidResponse\]/.test(lines[0]) && !/opt\.limit/.test(lines[0]), lines[0])
        st.over = () => socErr(400, 'query.compiler.malformed')
        resetGates()
        let lines2 = await logsDuring(() => listMarkets(opt()))
        assert.strictEqual(lines2.length, 1)
        assert.ok(/kind\[badRequest\]/.test(lines2[0]) && !/opt\.limit/.test(lines2[0]), lines2[0])
    })

})

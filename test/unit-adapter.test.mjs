import assert from 'assert'
import { checkAdapterContract } from 'w-dwdata-source/test/tools/adapterContract.mjs'
import { makeCotAdapter } from '../src/cotAdapter.mjs'
import { DATASETS, pickRaw, serRaws } from '../src/datasets.mjs'
import { yearReleaseEndMs } from '../src/release.mjs'
import { fxJson, tuesdays, rawRow } from './tools/socrata.mjs'


//規格: sgud/rule/rulebook.md 之 CF-ADP(鉤子); 以w-dwdata-source之契約檢查工具(test/tools/adapterContract.mjs)驗本來源之鉤子, 另驗年單位、開放中之年、空回應之分類與各年列數之列舉


let btc = fxJson('raw_133741_20260701_0731.json')
let SEL = { kind: 'code', code: '133741' }
let ad = makeCotAdapter(DATASETS.tff, SEL, 5000)
let DAY = 86400000


//envOf, 鉤子之環境(stub): fetch依序回傳responses之項
let envOf = (o) => {
    let calls = []
    let res = [...(o.responses || [])]
    return {
        calls,
        env: {
            from: o.from === undefined ? null : o.from,
            to: o.to === undefined ? null : o.to,
            now: o.now,
            today: o.today,
            timeGrace: o.timeGrace || 0,
            endpoint: 'http://127.0.0.1:9/',
            cache: o.cache || new Map(),
            needed: o.needed || [],
            fetch: async (req, classify) => {
                calls.push(req.url)
                let r = res.shift()
                if (r.kind !== undefined) {
                    return r
                }
                let c = classify(Buffer.from(JSON.stringify(r.body)))
                return { ...c, httpStatus: 200, attempts: 1, body: null, request: calls.length, fetchedAt: r.fetchedAt }
            },
        },
    }
}


describe('unit-adapter', function() {

    it('P1 鉤子之契約(w-dwdata-source之checkAdapterContract): 年之鍵依時間序; 真實回應之本體過checkStored, keysOf為穩定且不重複之報告日; 合併後之鍵為新舊之聯集、changed為兩者皆有而值改變者', function() {
        let raws = btc.map(pickRaw)
        let oldBody = serRaws(raws.slice(0, 3))
        let newBody = serRaws([{ ...raws[2], open_interest_all: '1' }, raws[3]])
        let bad = checkAdapterContract(ad, {
            days: tuesdays('2024-01-02', '2026-11-24'),
            bodies: [{ key: '2026', body: serRaws(raws) }],
            merges: [{ key: '2026', oldBody, newBody }],
        })
        assert.deepStrictEqual(bad, [])
        let p = (b) => ad.checkStored(b, { state: 'data' }, { key: '2026' }, null).parsed
        let m = ad.mergeBodies(p(oldBody), p(newBody))
        assert.deepStrictEqual(m.changed, ['2026-07-21'])
        assert.deepStrictEqual(ad.keysOf(p(m.body)), ['2026-07-07', '2026-07-14', '2026-07-21', '2026-07-28'])
        assert.strictEqual(ad.source, 'cftc')
        assert.strictEqual(ad.report, 'tff/133741')
        assert.strictEqual(ad.commit, 'merge')
    })

    it('P2 單位鍵: 4位數之年且不早於1986; 日期所屬之單位為其年', function() {
        for (let k of ['1986', '2026']) {
            assert.strictEqual(ad.isUnitKey(k), true, k)
        }
        for (let k of ['1985', '20261', '202', 'x026', 2026, null]) {
            assert.strictEqual(ad.isUnitKey(k), false, String(k))
        }
        assert.strictEqual(ad.unitKeyOfDay('2025-12-31'), '2025')
    })

    it('P3 開放中之年: 某年最後一份報告之估算公布時刻加timeGrace之前為開放(每輪重取), 之後關閉', function() {
        let end = yearReleaseEndMs(2025) //2026-01-05T20:30Z
        assert.strictEqual(ad.isOpen({ key: '2025' }, { now: end - 1, timeGrace: 0 }), true)
        assert.strictEqual(ad.isOpen({ key: '2025' }, { now: end, timeGrace: 0 }), false)
        assert.strictEqual(ad.isOpen({ key: '2025' }, { now: end + 10 * DAY, timeGrace: 60 * DAY }), true)
        assert.strictEqual(ad.isOpen({ key: '2025' }, { now: end + 60 * DAY, timeGrace: 60 * DAY }), false)
        assert.strictEqual(ad.isOpen({ key: '2026' }, { now: Date.parse('2026-12-03T00:00:00Z'), timeGrace: 0 }), true)
        //2018: 最後一個週二為聖誕節, 最後一份報告為12-24, 公布於12-28(週五)15:30美東
        let e18 = Date.parse('2018-12-28T20:30:00.000Z')
        assert.strictEqual(yearReleaseEndMs(2018), e18)
        assert.strictEqual(ad.isOpen({ key: '2018' }, { now: e18 - 1, timeGrace: 0 }), true)
        assert.strictEqual(ad.isOpen({ key: '2018' }, { now: e18, timeGrace: 0 }), false)
        //已存之檔取得於界線(估算公布時刻+timeGrace)之前者仍開放(界線之後確認一次); 取得於界線之時或之後、無檔或不合格(fetchedAt為null)者不因此開放; 取得時刻無法解析者寧重取
        let g = 60 * DAY
        let after = { now: end + g + DAY, timeGrace: g }
        let iso = (ms) => new Date(ms).toISOString()
        let open = (stored) => ad.isOpen({ key: '2025' }, after, stored)
        assert.strictEqual(open({ state: 'data', fetchedAt: iso(end + g - 1) }), true)
        assert.strictEqual(open({ state: 'unconfirmed', fetchedAt: iso(end) }), true)
        assert.strictEqual(open({ state: 'data', fetchedAt: iso(end + g) }), false)
        assert.strictEqual(open({ state: 'data', fetchedAt: iso(end + g + 1) }), false)
        assert.strictEqual(open({ state: 'absent', fetchedAt: null }), false)
        assert.strictEqual(open({ state: 'bad', fetchedAt: null }), false)
        assert.strictEqual(open(null), false)
        assert.strictEqual(open({ state: 'data', fetchedAt: 'x' }), true)
    })

    it('P7 讀取之列帶公布日之估算: 週一至週五之報告日依規則(1986年起), 週六、週日為null; 其他錯誤不吞(不是存在之日、早於1986年者拋錯)', function() {
        let mk = (d) => rawRow('133741', d)
        let body = serRaws([mk('2026-11-24'), mk('2026-11-27'), mk('2026-11-28'), mk('2026-11-29')].map(pickRaw))
        let p = ad.checkStored(body, { state: 'data' }, { key: '2026' }, null).parsed
        let rows = ad.rowsOf(p, 'cot', { from: null, to: null })
        assert.deepStrictEqual(rows.map((r) => [r.date, r.releaseDate, r.releaseAt]), [['2026-11-24', '2026-11-30', '2026-11-30T20:30:00.000Z'], ['2026-11-27', '2026-11-30', '2026-11-30T20:30:00.000Z'], ['2026-11-28', null, null], ['2026-11-29', null, null]])
        let old = makeCotAdapter(DATASETS.tff, SEL, 5000)
        let p2 = old.checkStored(serRaws([mk('1986-01-07')].map(pickRaw)), { state: 'data' }, { key: '1986' }, null).parsed
        assert.strictEqual(old.rowsOf(p2, 'cot', { from: null, to: null })[0].releaseDate, '1986-01-10')
        //本體之檢核(checkStored)先擋下此二者; 直接給rowsOf時估算之錯誤原樣拋出, 不填null
        assert.throws(() => ad.rowsOf({ rows: [{ date: '2026-02-31' }] }, 'cot', { from: null, to: null }), /^Error: invalid date: must be a date string YYYY-MM-DD$/)
        assert.throws(() => ad.rowsOf({ rows: [{ date: '1985-12-31' }] }, 'cot', { from: null, to: null }), /^Error: invalid date: must be 1986-01-01 or later$/)
    })

    it('P4 空回應之分類: 今年(美東)以後為transient(不寫、下輪再取), 過去之年為unconfirmed(寫記號、可重驗); 記號之本體須為空', function() {
        let now = Date.parse('2026-01-01T04:59:00Z') //美東為2025-12-31
        assert.strictEqual(ad.classifyEmpty({ key: '2025' }, {}, now), 'transient')
        assert.strictEqual(ad.classifyEmpty({ key: '2024' }, {}, now), 'unconfirmed')
        assert.strictEqual(ad.classifyEmpty({ key: '2025' }, {}, now + 60000), 'unconfirmed') //美東已入2026
        assert.strictEqual(ad.checkStored(Buffer.alloc(0), { state: 'unconfirmed' }, { key: '2024' }).ok, true)
        assert.strictEqual(ad.checkStored(Buffer.from('[]'), { state: 'unconfirmed' }, { key: '2024' }).ok, false)
    })

    it('P5 列舉單位(listUnits): 依各年之列數, 自市場最早之年(或dayStart之年)至今年(或dayEnd之年); 無任何列為marketNotFound; 請求失敗原樣記入failed', async function() {
        let years = [{ y: '2018', n: '39' }, { y: '2019', n: '52' }, { y: '2021', n: '52' }]
        let a = envOf({ today: '2022-03-01', responses: [{ body: years }] })
        let r = await ad.listUnits(a.env)
        assert.deepStrictEqual(r.units.map((u) => u.key), ['2018', '2019', '2020', '2021', '2022']) //2020無列亦列出(下輪以空回應分類), 早於市場之年不列
        assert.strictEqual(a.calls.length, 1)
        let b = envOf({ today: '2022-03-01', from: '2019-06-01', to: '2020-12-31', responses: [{ body: years }] })
        assert.deepStrictEqual((await ad.listUnits(b.env)).units.map((u) => u.key), ['2019', '2020'])
        let c = envOf({ today: '2022-03-01', responses: [{ body: [] }] })
        assert.deepStrictEqual(await ad.listUnits(c.env), { units: [], failed: [{ unit: null, kind: 'marketNotFound', httpStatus: null, attempts: 0 }], pending: 0 })
        let d = envOf({ today: '2022-03-01', responses: [{ kind: 'httpError', httpStatus: 503, attempts: 4, request: 1 }] })
        assert.deepStrictEqual((await ad.listUnits(d.env)).failed, [{ unit: null, kind: 'httpError', httpStatus: 503, attempts: 4, request: 1 }]) //保留env.fetch之呼叫序號
        for (let bad of [[{ y: '2018', n: 'x' }], [{ y: '2018', n: '0' }], [{ y: '2018', n: '3' }, { y: '2018', n: '4' }], [{ y: '18', n: '3' }], { y: '2018' }]) {
            let e = envOf({ today: '2022-03-01', responses: [{ body: bad }] })
            assert.strictEqual((await ad.listUnits(e.env)).failed[0].kind, 'invalidResponse', JSON.stringify(bad))
        }
    })

    it('P6 取得(obtain): 本單位起之相鄰須取之年以一個查詢取得(結果快取供其後之年, 帶回該查詢之取得時刻), 不相鄰者另取; 某年之列數少於各年列數之查詢所示為invalid(incomplete); 有列而各年列數無該年為invalid(noCount, 缺值不當成零); 無列而各年列數亦無該年為empty', async function() {
        let data = tuesdays('2024-01-02', '2025-12-30').map((d) => rawRow('133741', d))
        let cache = new Map([['years', { years: new Map([['2024', 53], ['2025', 52], ['2026', 47]]) }]])
        let a = envOf({ cache, needed: ['2024', '2025', '2027'], responses: [{ body: data, fetchedAt: 1000 }, { body: [], fetchedAt: 2000 }] })
        let o1 = await ad.obtain({ key: '2024' }, a.env)
        assert.strictEqual(o1.kind, 'ok')
        assert.strictEqual(o1.fetchedAt, 1000)
        assert.strictEqual(a.calls.length, 1)
        assert.ok(decodeURIComponent(a.calls[0]).includes('>= \'2024-01-01T00:00:00.000\' AND report_date_as_yyyy_mm_dd <= \'2025-12-31T00:00:00.000\''))
        let o2 = await ad.obtain({ key: '2025' }, a.env)
        assert.strictEqual(o2.kind, 'ok')
        assert.strictEqual(o2.fetchedAt, 1000)
        assert.strictEqual(a.calls.length, 1) //快取
        let o3 = await ad.obtain({ key: '2027' }, a.env)
        assert.deepStrictEqual(o3, { kind: 'empty', result: { year: '2027' }, fetchedAt: 2000 })
        assert.strictEqual(a.calls.length, 2)
        let b = envOf({ cache: new Map([['years', { years: new Map([['2026', 47]]) }]]), needed: ['2026'], responses: [{ body: [] }] })
        assert.deepStrictEqual(await ad.obtain({ key: '2026' }, b.env), { kind: 'invalid', code: 'incomplete' })
        let c = envOf({ cache: new Map([['years', { years: new Map([['2024', 53]]) }]]), needed: ['2025'], responses: [{ body: data.filter((x) => x.report_date_as_yyyy_mm_dd.startsWith('2025')) }] })
        assert.deepStrictEqual(await ad.obtain({ key: '2025' }, c.env), { kind: 'invalid', code: 'noCount' })
        //分頁: 取得時刻為第一頁(最早)者
        let ad100 = makeCotAdapter(DATASETS.tff, SEL, 100)
        let pages = [{ body: data.slice(0, 100), fetchedAt: 3000 }, { body: data.slice(99), fetchedAt: 4000 }]
        let d = envOf({ cache: new Map([['years', { years: new Map([['2024', 53], ['2025', 52]]) }]]), needed: ['2024', '2025'], responses: pages })
        let od = await ad100.obtain({ key: '2024' }, d.env)
        assert.deepStrictEqual([od.kind, od.fetchedAt, d.calls.length], ['ok', 3000, 2])
        //單一回應即可判定之逐列不合, 帶該請求之request; 須比對多列者(可能跨頁)不帶
        let y25 = data.filter((x) => x.report_date_as_yyyy_mm_dd.startsWith('2025'))
        let bads = [
            ['invalidRow', ad, [{ ...y25[0], id: undefined }]],
            ['dateOutOfRange', ad, [{ ...y25[0], report_date_as_yyyy_mm_dd: '2027-01-05T00:00:00.000' }]],
            ['marketMismatch', ad, [{ ...y25[0], cftc_contract_market_code: '146021' }]],
            ['overflow', ad100, Array.from({ length: 100 }, (_, i) => ({ ...y25[0], report_date_as_yyyy_mm_dd: '2025-01-01T00:00:00.000', id: `S${i}` }))],
        ]
        for (let [code, a1, body] of bads) {
            let e = envOf({ cache: new Map([['years', { years: new Map([['2025', 52]]) }]]), needed: ['2025'], responses: [{ body }] })
            assert.deepStrictEqual(await a1.obtain({ key: '2025' }, e.env), { kind: 'invalid', code, request: 1 }, code)
        }
        let conflict = envOf({ cache: new Map([['years', { years: new Map([['2025', 52]]) }]]), needed: ['2025'], responses: [{ body: [y25[0], { ...y25[0], open_interest_all: '1' }] }] })
        assert.deepStrictEqual(await ad.obtain({ key: '2025' }, conflict.env), { kind: 'invalid', code: 'idConflict', request: undefined })
    })

})

import assert from 'assert'
import fs from 'fs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import { createFakeServer } from 'w-dwdata-source/test/tools/fakeServer.mjs'
import { install, uninstall } from 'w-dwdata-source/test/tools/netGuard.mjs'
import { resetGates } from 'w-dwdata-source/test/tools/resetGates.mjs'
import { socrata, rawRow, tuesdays, json, socErr, UNIVERSE } from './tools/socrata.mjs'
import { downloadCot, saveCot } from '../src/cot.mjs'
import { rawToRow, pickRaw } from '../src/datasets.mjs'
import { withRelease } from '../src/cotAdapter.mjs'


//規格: sgud/rule/rulebook.md 之 CF-REQ(請求之內容與分類)、CF-DL(下載); 重試、退避、Retry-After、節制、停抓之通用政策由w-dwdata-source負責(其測試api-request), 本檔驗本套件之接線與來源特有之分類
//原型之測試A1~A24移入改寫: 請求層之等待時刻(A11~A13、A21、A24)改由底層之測試負責, 本檔只驗「經底層之請求端」(5xx重試後成功、429停抓、400/404不重試)


let D_ALL = tuesdays('2024-01-02', '2026-11-24')
let expect = (code, dates, ver = () => 1) => dates.map((d) => withRelease(rawToRow(pickRaw(rawRow(code, d, ver(code, d))))))


//captureLog, 收集console.log之輸出
let captureLog = async (fn) => {
    let out = []
    let orig = console.log
    console.log = (...a) => {
        out.push(a.join(' '))
    }
    try {
        await fn()
    }
    finally {
        console.log = orig
    }
    return out
}


describe('api-download', function() {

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

    afterEach(function() {
        sv.releaseAll()
    })

    after(async function() {
        await sv.close()
        let v = uninstall()
        assert.deepStrictEqual(v, [], '不得連出本機')
    })

    let opt = (o = {}) => ({ endpoint: sv.base, timeRequestGap: 0, timeRetry: 1, timeRetryMax: 5, ...o })

    it('A1 請求之內容: GET、路徑為資料集之resource; 各年之列數之查詢只含$select、$where、$group、$order、$limit, 各列之查詢只含$select、$where、$order、$limit; 送Accept: application/json, 不帶金鑰、Cookie、使用端資訊', async function() {
        let rows = await downloadCot('133741', '2026-07-01', '2026-07-31', opt())
        assert.strictEqual(rows.length, 4)
        assert.deepStrictEqual(st.log.map((x) => x.kind), ['years', 'rows'])
        assert.deepStrictEqual(st.log[0].keys, ['$select', '$where', '$group', '$order', '$limit'])
        assert.deepStrictEqual(st.log[1].keys, ['$select', '$where', '$order', '$limit'])
        assert.strictEqual(st.log[0].where, 'cftc_contract_market_code=\'133741\'')
        assert.strictEqual(st.log[1].where, 'cftc_contract_market_code=\'133741\' AND report_date_as_yyyy_mm_dd >= \'2026-01-01T00:00:00.000\' AND report_date_as_yyyy_mm_dd <= \'2026-12-31T00:00:00.000\'')
        for (let x of st.log) {
            assert.strictEqual(x.method, 'GET')
            assert.strictEqual(x.ds, 'gpe5-46if')
            assert.strictEqual(x.headers.accept, 'application/json')
            for (let h of ['authorization', 'cookie', 'x-app-token', 'referer', 'from']) {
                assert.ok(!(h in x.headers), h)
            }
            assert.ok(!('user-agent' in x.headers) || /^(node|undici)/.test(x.headers['user-agent']), x.headers['user-agent']) //不設User-Agent(只有fetch之預設)
        }
    })

    it('A2 opt.dataset為tffCombined時路徑為yw9f-hn96', async function() {
        await downloadCot('133741', '2026-07-01', '2026-07-31', opt({ dataset: 'tffCombined' }))
        assert.ok(st.log.length === 2 && st.log.every((x) => x.ds === 'yw9f-hn96'))
    })

    it('A3 依市場名稱: where為市場名稱之逐字比對(雙空白保留、單引號重複一次); 回傳之列之市場名稱與指定相符; 契約代碼小寫者轉大寫', async function() {
        let rows = await downloadCot(UNIVERSE['146021'], '2026-11-01', '2026-11-30', opt())
        assert.deepStrictEqual(rows, expect('146021', ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24']))
        assert.strictEqual(st.log[0].where, 'market_and_exchange_names=\'ETHER CASH SETTLED - CHICAGO MERCANTILE EXCHANGE\'')
        st.log.length = 0
        await downloadCot('O\'BRIEN  - X EXCHANGE', '2026-11-01', '2026-11-30', opt())
        assert.strictEqual(st.log[0].where, 'market_and_exchange_names=\'O\'\'BRIEN  - X EXCHANGE\'')
        st.log.length = 0
        st.codes = ['133741', '12460+']
        let r2 = await downloadCot('12460+', '2026-11-01', '2026-11-30', opt())
        assert.strictEqual(r2.length, 4)
        st.log.length = 0
        st.codes = ['133LM1']
        await downloadCot('133lm1', '2026-11-01', '2026-11-30', opt())
        assert.strictEqual(st.log[0].where, 'cftc_contract_market_code=\'133LM1\'')
    })

    it('A4 未給迄日(undefined或null): 取至最新; 起迄依報告日裁切(含); 列依報告日遞增並帶公布日之估算', async function() {
        let a = await downloadCot('133741', '2026-11-01', undefined, opt())
        let b = await downloadCot('133741', '2026-11-01', null, opt())
        assert.deepStrictEqual(a, expect('133741', ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24']))
        assert.deepStrictEqual(b, a)
        assert.deepStrictEqual(a.map((r) => r.releaseDate), ['2026-11-06', '2026-11-16', '2026-11-20', '2026-11-30'])
        assert.strictEqual(a[3].releaseAt, '2026-11-30T20:30:00.000Z')
        let c = await downloadCot('133741', '2025-12-23', '2026-01-06', opt())
        assert.deepStrictEqual(c.map((r) => r.date), ['2025-12-23', '2025-12-30', '2026-01-06'])
    })

    it('A5 期間內無資料: 空陣列(只送各年之列數之請求); 市場不存在(各年之列數為空): undefined並印出kind為marketNotFound', async function() {
        let a = await downloadCot('133741', '2020-01-01', '2020-12-31', opt())
        assert.deepStrictEqual(a, [])
        assert.deepStrictEqual(st.log.map((x) => x.kind), ['years'])
        let out = await captureLog(async () => {
            let b = await downloadCot('999999', '2020-01-01', '2026-12-31', opt())
            assert.strictEqual(b, undefined)
        })
        assert.ok(out.some((s) => s.includes('kind[marketNotFound]')), out.join('|'))
    })

    it('A6 分頁(opt.limit): 結果與一頁取完者逐值相同; 恰整頁之資料多送一個請求確認已取完', async function() {
        let full = await downloadCot('133741', '2024-01-01', '2026-12-31', opt())
        assert.deepStrictEqual(full, expect('133741', D_ALL))
        st.log.length = 0
        let paged = await downloadCot('133741', '2024-01-01', '2026-12-31', opt({ limit: 100 }))
        assert.deepStrictEqual(paged, full)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 2)
        st.log.length = 0
        st.dates = D_ALL.slice(0, 100)
        let exact = await downloadCot('133741', '2024-01-01', '2026-12-31', opt({ limit: 100 }))
        assert.strictEqual(exact.length, 100)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 2)
    })

    it('A7 整頁皆同一報告日而無法前進(overflow)、同一報告日兩個識別(duplicate): 不重試, undefined; 跨頁之同一識別內容不同(idConflict): 多年之查詢改為逐年重取, 重取一致即正確', async function() {
        let d = '2026-03-03T00:00:00.000'
        st.rows = (rq, rows) => {
            let base = rows.find((x) => x.report_date_as_yyyy_mm_dd === d)
            return Array.from({ length: 120 }, (_, i) => ({ ...base, id: `${base.id}${i}` }))
        }
        assert.strictEqual(await downloadCot('133741', '2026-01-01', '2026-12-31', opt({ limit: 100 })), undefined)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 2)
        st.log.length = 0
        st.rows = (rq, rows) => [...rows, { ...rows[rows.length - 1], id: 'X1' }]
        assert.strictEqual(await downloadCot('133741', '2026-01-01', '2026-12-31', opt()), undefined)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
        st.log.length = 0
        let n = 0
        st.rows = (rq, rows) => {
            n++
            return n === 2 ? rows.map((x, i) => (i === 0 ? { ...x, open_interest_all: '1' } : x)) : rows
        }
        let r = await downloadCot('133741', '2024-01-01', '2026-12-31', opt({ limit: 100 }))
        assert.deepStrictEqual(r, expect('133741', D_ALL))
        let reqs = st.log.filter((x) => x.kind === 'rows').map((x) => /'(\d{4})-01-01T00:00:00\.000' AND .*'(\d{4})-12-31T/.exec(x.where)).filter((m) => m !== null).map((m) => `${m[1]}~${m[2]}`)
        assert.deepStrictEqual(reqs, ['2024~2026', '2024~2024', '2025~2025', '2026~2026']) //第2頁(自2025某日起)之衝突使多年之查詢改為逐年
    })

    it('A8 HTTP 5xx經底層重試(retryTimes)後成功即回傳; 重試用盡為undefined(請求數為retryTimes+1)', async function() {
        let k = 0
        st.over = (rq, kind) => (kind === 'rows' && k++ < 2 ? { status: 503, body: 'busy' } : undefined)
        let a = await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ retryTimes: 3 }))
        assert.strictEqual(a.length, 4)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 3)
        st.log.length = 0
        st.over = (rq, kind) => (kind === 'rows' ? { status: 500, body: 'x' } : undefined)
        let out = await captureLog(async () => {
            assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ retryTimes: 2 })), undefined)
        })
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 3)
        assert.ok(out.some((s) => s.includes('kind[httpError] status[500]')), out.join('|'))
    })

    it('A9 HTTP 400(SoQL有誤)與404(資料集不存在)不重試: 紀錄含Socrata之錯誤代碼(經遮罩與截斷), 不含網址、查詢與主機', async function() {
        st.over = (rq, kind) => (kind === 'rows' ? socErr(400, 'query.compiler.malformed') : undefined)
        let out = await captureLog(async () => {
            assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt()), undefined)
        })
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
        assert.ok(out.some((s) => s.includes('kind[badRequest] status[400] code[query.compiler.malformed]')), out.join('|'))
        st.log.length = 0
        st.over = () => socErr(404, 'dataset.missing')
        let out2 = await captureLog(async () => {
            assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt()), undefined)
        })
        assert.strictEqual(st.log.length, 1)
        assert.ok(out2.some((s) => s.includes('kind[notFound] status[404] code[dataset.missing]')), out2.join('|'))
        for (let s of [...out, ...out2]) {
            assert.ok(!s.includes('127.0.0.1') && !s.includes('resource') && !s.includes('$where') && !s.includes(sv.host), s)
        }
    })

    it('A10 2xx而回應之形狀不合格(非JSON、物件而非陣列、超過每頁筆數、項非物件): invalidResponse重試, 用盡為undefined; 逐列檢核不合格者(列不合格、報告日超出請求、代號不符): 不重試(只該年失敗)', async function() {
        let shapes = [
            { status: 200, body: 'not json' },
            json({ error: true }),
            json(Array.from({ length: 101 }, () => ({}))),
            json([1, 2]),
        ]
        for (let [i, s] of shapes.entries()) {
            st.log.length = 0
            st.over = (rq, kind) => (kind === 'rows' ? s : undefined)
            resetGates()
            assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ retryTimes: 1, limit: 100 })), undefined, `shape ${i}`)
            assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 2, `shape ${i}`)
        }
        delete st.over
        let rowBads = [
            (x) => ({ ...x, id: undefined }),
            (x) => ({ ...x, report_date_as_yyyy_mm_dd: '2027-01-05T00:00:00.000' }),
            (x) => ({ ...x, cftc_contract_market_code: '146021' }),
        ]
        for (let [i, f] of rowBads.entries()) {
            st.log.length = 0
            resetGates() //前一形狀之用盡已停抓同鍵(冷卻)
            st.rows = (rq, rows) => rows.map((x, j) => (j === 1 ? f(x) : x))
            let out = await captureLog(async () => {
                assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ retryTimes: 3 })), undefined, `row ${i}`)
            })
            assert.ok(out.some((s) => s.includes('can not download cot tff code[133741] kind[invalid]')), out.join('|')) //分類與存檔一致(w-dwdata-source 1.0.2)
            assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1, `row ${i}`)
        }
        //多出一列報告日超出請求者(該年之列數仍足): 仍不合格(來源未依查詢之起訖)
        st.log.length = 0
        st.rows = (rq, rows) => [...rows, { ...rows[rows.length - 1], id: 'Z9', report_date_as_yyyy_mm_dd: '2027-01-05T00:00:00.000' }]
        assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt()), undefined)
        //報告日倒退(來源未依$order): 不合格
        st.log.length = 0
        st.rows = (rq, rows) => [rows[1], rows[0], ...rows.slice(2)]
        assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt()), undefined)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
        //依市場名稱者, 回應之列之名稱不符: 不合格
        st.log.length = 0
        st.rows = (rq, rows) => rows.map((x, j) => (j === 0 ? { ...x, market_and_exchange_names: 'OTHER - X' } : x))
        let outName = await captureLog(async () => {
            assert.strictEqual(await downloadCot(UNIVERSE['146021'], '2026-11-01', '2026-11-30', opt()), undefined)
        })
        assert.ok(outName.some((s) => s.includes('can not download cot tff market kind[invalid]')), outName.join('|')) //取得端逐列檢核即攔下
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
    })

    it('A11 連線中斷: 經底層重試後成功', async function() {
        let k = 0
        st.over = (rq, kind) => (kind === 'rows' && k++ === 0 ? 'destroy' : undefined)
        let a = await downloadCot('133741', '2026-11-01', '2026-11-30', opt())
        assert.strictEqual(a.length, 4)
    })

    it('A12 429且Retry-After超過timeRetryMax: 不重試並停抓同鍵(同一輪其後之請求不送出); 存檔之結果halted為true', async function() {
        st.over = (rq, kind) => (kind === 'rows' ? { status: 429, headers: { 'retry-after': '120' }, body: 'slow down' } : undefined)
        assert.strictEqual(await downloadCot('133741', '2026-11-01', '2026-11-30', opt()), undefined)
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
        resetGates()
        st.log.length = 0
        let fd = 'test/_tmp/api-download/a12'
        let r = await saveCot('t', '133741', { ...opt(), fdData: fd, dayEnd: '2026-12-31' })
        assert.strictEqual(r.halted, true)
        assert.strictEqual(r.status, 'failed')
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind]), [['2024', 'rateLimited'], ['2025', 'rateLimited'], ['2026', 'rateLimited']])
        assert.strictEqual(st.log.filter((x) => x.kind === 'rows').length, 1)
        resetGates()
        fs.rmSync('test/_tmp/api-download', { recursive: true, force: true })
    })

    it('A13 執行參數無效改用預設且不拋錯(retryTimes、limit、timeRequestGap); 整數類接受數字字串; opt.debug為true時經opt.funLog警告, 不含傳入之值', async function() {
        getOptReader.resetWarned() //同鍵同原因每行程只警告一次: 先重設(他檔可能已觸發)
        let warns = []
        let a = await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ retryTimes: 'SECRET-VALUE', limit: -5, debug: true, funLog: (...m) => warns.push(m.join(' ')) }))
        assert.strictEqual(a.length, 4)
        assert.strictEqual(st.log[1].limit, 5000)
        assert.ok(warns.some((w) => w.includes('opt.retryTimes')), warns.join('|'))
        assert.ok(warns.some((w) => w.includes('opt.limit')), warns.join('|'))
        assert.ok(warns.every((w) => !w.includes('SECRET-VALUE') && !w.includes('-5')), warns.join('|'))
        st.log.length = 0
        await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ limit: '100' }))
        assert.strictEqual(st.log[1].limit, 100)
    })

    it('A14 useShowLog: 印進度, 訊息不含網址、查詢與主機', async function() {
        let out = await captureLog(async () => {
            await downloadCot('133741', '2026-11-01', '2026-11-30', opt({ useShowLog: true }))
        })
        assert.ok(out.length > 0)
        for (let s of out) {
            assert.ok(!s.includes('127.0.0.1') && !s.includes(sv.host) && !s.includes('$where') && !s.includes('resource'), s)
        }
    })

})

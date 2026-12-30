import assert from 'assert'
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { createFakeServer } from 'w-dwdata-source/test/tools/fakeServer.mjs'
import { install, uninstall } from 'w-dwdata-source/test/tools/netGuard.mjs'
import { resetGates } from 'w-dwdata-source/test/tools/resetGates.mjs'
import { stopAtSyncDone } from 'w-dwdata-source/test/tools/syncStop.mjs'
import { runSave, realTimers } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { socrata, rawRow, tuesdays, json } from './tools/socrata.mjs'
import { saveCot, readCot, downloadCot, syncCot } from '../src/cot.mjs'
import { rawToRow, pickRaw, DATASETS } from '../src/datasets.mjs'
import { withRelease, makeCotAdapter } from '../src/cotAdapter.mjs'
import { readSaveSettings } from '../src/opts.mjs'
import { yearReleaseEndMs } from '../src/release.mjs'
import { etClock } from '../src/etClock.mjs'


//規格: sgud/rule/rulebook.md 之 CF-UNIT(年單位與補抓)、CF-H1(回應之完整)、CF-SYNC(同步), 及家族缺陷 G1(中間單位補回)、G2(空回應不永缺)、G3(單位失敗不停)、G13(不完整之回應不刪舊列)、H1(不完整之回應不當成功)
//本機假伺服器(w-dwdata-source之fakeServer, listen(0))＋模擬來源(test/tools/socrata.mjs); 非本機之連線一律擋下, 各檔結束時斷言0次


let ROOT = path.resolve('test/_tmp/api-save')
let THIS_YEAR = Number(etClock.dayOf(Date.now()).slice(0, 4))
let D_ALL = tuesdays('2024-01-02', '2026-11-24') //2024: 53週、2025: 52週、2026: 47週
let BIG_GRACE = 100 * 365 * 86400000 //100年: 使各年皆為開放中(不依執行之日期)


//expect, 模擬來源之列經本套件之轉換(含公布日之估算)應得之列
let expect = (code, dates, ver = () => 1) => dates.map((d) => withRelease(rawToRow(pickRaw(rawRow(code, d, ver(code, d))))))

//unitFile, 單位檔之路徑
let unitFile = (fd, name, folder, y, ext) => path.join(fd, name, 'cftc', 'tff', folder, `${y}.${ext}`)

//rowsReqs, 各列之請求之報告日範圍(自$where取出)
let rowsReqs = (st) => st.log.filter((x) => x.kind === 'rows').map((x) => {
    let a = /report_date_as_yyyy_mm_dd >= '(\d{4}-\d{2}-\d{2})/.exec(x.where)
    let b = /report_date_as_yyyy_mm_dd <= '(\d{4}-\d{2}-\d{2})/.exec(x.where)
    return `${a[1]}~${b[1]}`
})


describe('api-save', function() {

    let sv = null
    let st = {}
    let fd = null
    let caseNo = 0

    before(async function() {
        install()
        sv = await createFakeServer(socrata(st))
    })

    beforeEach(function() {
        for (let k of Object.keys(st)) {
            delete st[k]
        }
        st.log = []
        caseNo++
        fd = path.join(ROOT, `c${caseNo}`)
        fs.rmSync(fd, { recursive: true, force: true })
        resetGates()
    })

    afterEach(function() {
        sv.releaseAll()
    })

    after(async function() {
        await sv.close()
        let v = uninstall()
        fs.rmSync(ROOT, { recursive: true, force: true })
        assert.deepStrictEqual(v, [], '不得連出本機')
    })

    let opt = (o = {}) => ({ endpoint: sv.base, fdData: fd, timeRequestGap: 0, timeRetry: 1, timeRetryMax: 5, dayEnd: '2026-12-31', ...o })

    it('V1 首次存檔: 先以一個請求取各年之列數, 相鄰之三年以一個查詢取得; 每年一個單位檔(<fdData>/<name>/cftc/tff/<代號>/<年>.body.gz與.head.json); readCot與downloadCot逐值相同且等於來源', async function() {
        let r = await saveCot('t', '133741', opt())
        assert.strictEqual(r.status, 'saved')
        assert.deepStrictEqual(r.failed, [])
        assert.deepStrictEqual(r.added.map((a) => [a.unit, a.n]), [['2024', 53], ['2025', 52], ['2026', 47]])
        assert.deepStrictEqual(st.log.map((x) => x.kind), ['years', 'rows'])
        assert.deepStrictEqual(rowsReqs(st), ['2024-01-01~2026-12-31'])
        for (let y of ['2024', '2025', '2026']) {
            assert.ok(fs.existsSync(unitFile(fd, 't', '133741', y, 'body.gz')), y)
            assert.ok(fs.existsSync(unitFile(fd, 't', '133741', y, 'head.json')), y)
        }
        let head = JSON.parse(fs.readFileSync(unitFile(fd, 't', '133741', '2025', 'head.json'), 'utf8'))
        assert.strictEqual(head.source, 'cftc')
        assert.strictEqual(head.report, 'tff/133741')
        assert.strictEqual(head.unit, '2025')
        assert.strictEqual(head.state, 'data')
        let body = JSON.parse(zlib.gunzipSync(fs.readFileSync(unitFile(fd, 't', '133741', '2025', 'body.gz'))).toString('utf8'))
        assert.strictEqual(body.length, 52)
        assert.ok(!(':id' in body[0]) && !(':version' in body[0])) //只存本套件取用之鍵
        let rows = await readCot(fd, 't', '133741')
        assert.deepStrictEqual(rows, expect('133741', D_ALL))
        let dl = await downloadCot('133741', '2024-01-01', '2026-12-31', { endpoint: sv.base, timeRequestGap: 0 })
        assert.deepStrictEqual(dl, rows)
        assert.strictEqual(rows[rows.length - 1].releaseDate, '2026-11-30') //2026-11-24(感恩節之週)
    })

    it('V2 續存: 已存且已過開放期之年略過(不請求、不寫), 開放中之年(今年, 及去年至其最後一份報告之估算公布時刻後timeGrace內)每輪重取; 內容不變者不寫', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let mt = {}
        for (let y of ['2024', '2025', '2026']) {
            mt[y] = fs.statSync(unitFile(fd, 't', '133741', y, 'body.gz')).mtimeMs
        }
        st.log.length = 0
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let open = ['2024', '2025', '2026'].filter((y) => Date.now() < yearReleaseEndMs(Number(y)))
        assert.deepStrictEqual(rowsReqs(st), open.length === 0 ? [] : [`${open[0]}-01-01~${open[open.length - 1]}-12-31`])
        assert.strictEqual(r.nSkipped, 3 - open.length)
        assert.strictEqual(r.nUnchanged, open.length)
        assert.strictEqual(r.status, 'upToDate')
        for (let y of ['2024', '2025', '2026']) {
            assert.strictEqual(fs.statSync(unitFile(fd, 't', '133741', y, 'body.gz')).mtimeMs, mt[y], y)
        }
        //refetchRecent為3: 三年皆強制重取, 相鄰者一個查詢
        st.log.length = 0
        let r2 = await saveCot('t', '133741', opt({ timeGrace: 0, refetchRecent: 3 }))
        assert.deepStrictEqual(rowsReqs(st), ['2024-01-01~2026-12-31'])
        assert.strictEqual(r2.nUnchanged, 3)
        //使用者所給之timeGrace(大於計時器上限約24.8日者亦然)決定開放期: 100年使三年皆開放而重取
        st.log.length = 0
        let r3 = await saveCot('t', '133741', opt({ timeGrace: BIG_GRACE }))
        assert.deepStrictEqual(rowsReqs(st), ['2024-01-01~2026-12-31'])
        assert.strictEqual(r3.nSkipped, 0)
        assert.strictEqual(r3.nUnchanged, 3)
    })

    it('V3 G1 中間之年檔刪除、只剩其一、損壞或雜湊不符者下輪補回(只重取該年); 讀取遇不合格之年檔即reject固定訊息(不含路徑)', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let truth = expect('133741', D_ALL)
        let cases = [
            ['刪兩檔', () => {
                fs.rmSync(unitFile(fd, 't', '133741', '2025', 'body.gz'))
                fs.rmSync(unitFile(fd, 't', '133741', '2025', 'head.json'))
            }, false],
            ['只刪表頭', () => fs.rmSync(unitFile(fd, 't', '133741', '2025', 'head.json')), true], //只剩本體亦拒讀, 不靜默少該年之列(w-dwdata-source 1.0.2)
            ['只刪本體', () => fs.rmSync(unitFile(fd, 't', '133741', '2025', 'body.gz')), true],
            ['本體損壞', () => fs.writeFileSync(unitFile(fd, 't', '133741', '2025', 'body.gz'), Buffer.from('garbage')), true],
            ['本體可解而內容不合', () => fs.writeFileSync(unitFile(fd, 't', '133741', '2025', 'body.gz'), zlib.gzipSync(Buffer.from('[1,2,3]'))), true],
        ]
        for (let [nm, act, readRejects] of cases) {
            act()
            if (readRejects) {
                await assert.rejects(readCot(fd, 't', '133741'), (err) => /^invalid data file: must be a complete file written by the save function \(save again to fetch it\), report\[tff\/133741\] unit\[2025\]$/.test(err.message) && !err.message.includes(fd), nm)
            }
            st.log.length = 0
            let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
            assert.deepStrictEqual(r.failed, [], nm)
            assert.ok(rowsReqs(st).some((s) => s.startsWith('2025-01-01~')), nm) //重取該年(與開放中之年相鄰者併為一個查詢)
            assert.ok(!rowsReqs(st).some((s) => s.startsWith('2024')), nm)
            assert.deepStrictEqual(await readCot(fd, 't', '133741'), truth, nm)
        }
    })

    it('V4 G2 過去之年回空(期間內無列)記為unconfirmed(寫記號、記入missing, 其後略過且仍回報); recheckMissing重驗, 來源補上即存入; 今年回空為transient(不寫、計入pending)', async function() {
        st.dates = D_ALL.filter((d) => !d.startsWith('2025'))
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r.failed, [])
        assert.strictEqual(r.nMarked, 1)
        assert.deepStrictEqual(r.missing, [{ dataset: 'cot', unit: '2025' }])
        let head = JSON.parse(fs.readFileSync(unitFile(fd, 't', '133741', '2025', 'head.json'), 'utf8'))
        assert.strictEqual(head.state, 'unconfirmed')
        st.log.length = 0
        let r2 = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.ok(!rowsReqs(st).some((s) => s.startsWith('2025')))
        assert.deepStrictEqual(r2.missing, [{ dataset: 'cot', unit: '2025' }])
        //來源補上: 不重驗則仍略過; recheckMissing則重取並存入
        st.dates = D_ALL
        let r3 = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r3.missing, [{ dataset: 'cot', unit: '2025' }])
        st.log.length = 0
        let r4 = await saveCot('t', '133741', opt({ timeGrace: 0, recheckMissing: true }))
        assert.ok(rowsReqs(st).some((s) => s.startsWith('2025')))
        assert.deepStrictEqual(r4.missing, [])
        assert.deepStrictEqual(r4.added.map((a) => [a.unit, a.n]), [['2025', 52]])
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), expect('133741', D_ALL))
        //今年回空(資料只到去年): transient, 不寫記號
        let fd2 = path.join(fd, 'x')
        st.dates = tuesdays(`${THIS_YEAR - 2}-01-03`, `${THIS_YEAR - 1}-06-30`)
        let r5 = await saveCot('t', '133741', { ...opt({ timeGrace: 0, fdData: fd2 }), dayEnd: undefined })
        assert.deepStrictEqual(r5.failed, [])
        assert.strictEqual(r5.nPending, 1)
        assert.ok(!fs.existsSync(unitFile(fd2, 't', '133741', String(THIS_YEAR), 'head.json')))
    })

    it('V4b 已存之檔不合格而來源無該年之資料(回空): 不寫記號、不動原檔, failed之kind為unrepaired(w-dwdata-source 1.0.2)', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let fpBody = unitFile(fd, 't', '133741', '2025', 'body.gz')
        let fpHead = unitFile(fd, 't', '133741', '2025', 'head.json')
        fs.writeFileSync(fpBody, Buffer.from('garbage'))
        let head = fs.readFileSync(fpHead)
        st.dates = D_ALL.filter((d) => !d.startsWith('2025')) //中間之年(2025)來源無列
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.strictEqual(r.status, 'failed')
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind]), [['2025', 'unrepaired']])
        assert.strictEqual(r.nMarked, 0)
        assert.ok(fs.readFileSync(fpBody).equals(Buffer.from('garbage')))
        assert.ok(fs.readFileSync(fpHead).equals(head))
        //只剩無法解析之本體者亦然: 不以記號覆蓋
        fs.rmSync(fpHead)
        let r2 = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r2.failed.map((f) => [f.unit, f.kind]), [['2025', 'unrepaired']])
        assert.ok(fs.readFileSync(fpBody).equals(Buffer.from('garbage')))
        assert.ok(!fs.existsSync(fpHead))
    })

    it('V5 G3 某年之列不合格只該年失敗(kind為invalid, 不寫、不停抓), 相鄰之他年改為逐年重取而照常存入; 下輪只重取失敗之年', async function() {
        st.rows = (rq, rows) => rows.map((x) => (x.report_date_as_yyyy_mm_dd === '2025-03-04T00:00:00.000' ? { ...x, cftc_contract_market_code: '146021' } : x))
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.strictEqual(r.status, 'failed')
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind, f.request]), [['2025', 'invalid', 4]]) //request: 判定所依之請求(1各年列數, 2三年併查, 3~5逐年重取)
        assert.deepStrictEqual(r.added.map((a) => a.unit), ['2024', '2026'])
        assert.deepStrictEqual(rowsReqs(st), ['2024-01-01~2026-12-31', '2024-01-01~2024-12-31', '2025-01-01~2025-12-31', '2026-01-01~2026-12-31'])
        assert.strictEqual(r.halted, false)
        assert.ok(!fs.existsSync(unitFile(fd, 't', '133741', '2025', 'head.json')))
        //來源修正後, 下輪只重取2025(及開放中之年)
        delete st.rows
        st.log.length = 0
        let r2 = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r2.failed, [])
        assert.ok(rowsReqs(st)[0].startsWith('2025-01-01~'))
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), expect('133741', D_ALL))
    })

    it('V5b 同一報告日兩列(識別不同)之年: 該年失敗且kind為invalid(取得端即攔下, 不交寫前驗), 他年照存', async function() {
        st.rows = (rq, rows) => {
            let i = rows.findIndex((x) => x.report_date_as_yyyy_mm_dd === '2025-06-03T00:00:00.000')
            return i < 0 ? rows : [...rows.slice(0, i + 1), { ...rows[i], id: 'DUP1' }, ...rows.slice(i + 1)]
        }
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind, f.request]), [['2025', 'invalid', null]]) //須比對多列者(可能跨頁)不帶request
        assert.deepStrictEqual(r.added.map((a) => a.unit), ['2024', '2026'])
    })

    it('V5c 多年之查詢改逐年重取時, 某年之重取請求失敗(5xx用盡)只該年失敗, 他年照存', async function() {
        st.rows = (rq, rows) => rows.map((x) => (x.report_date_as_yyyy_mm_dd === '2025-03-04T00:00:00.000' ? { ...x, cftc_contract_market_code: '146021' } : x))
        st.over = (rq, kind) => {
            let w = rq.query.get('$where') || ''
            return kind === 'rows' && w.includes('>= \'2025-01-01') && w.includes('<= \'2025-12-31') ? { status: 503, body: 'busy' } : undefined
        }
        let r = await saveCot('t', '133741', opt({ timeGrace: 0, retryTimes: 1 }))
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind, f.httpStatus, f.request]), [['2025', 'httpError', 503, 4]])
        assert.deepStrictEqual(r.added.map((a) => a.unit), ['2024', '2026'])
        assert.strictEqual(r.halted, false)
    })

    it('V6 G3 某查詢之請求失敗(5xx重試用盡)只使其所涵蓋之年失敗, 不相鄰之他年照常取得', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        fs.rmSync(unitFile(fd, 't', '133741', '2024', 'body.gz'))
        fs.rmSync(unitFile(fd, 't', '133741', '2024', 'head.json'))
        fs.rmSync(unitFile(fd, 't', '133741', '2026', 'body.gz'))
        fs.rmSync(unitFile(fd, 't', '133741', '2026', 'head.json'))
        st.over = (rq, kind) => (kind === 'rows' && (rq.query.get('$where') || '').includes('>= \'2024-01-01') ? { status: 503, body: 'busy' } : undefined)
        let r = await saveCot('t', '133741', opt({ timeGrace: 0, retryTimes: 1 }))
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind, f.httpStatus, f.request]), [['2024', 'httpError', 503, 2]])
        assert.deepStrictEqual(r.added.map((a) => a.unit), ['2026'])
        assert.strictEqual(r.halted, false)
    })

    it('V7 G13 新回應少了已存之週(來源刪列)時保留舊列並記入notInResponse(status為anomaly), 不自動刪除; 同週之值改變以新值為準並計入changed', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        st.dates = D_ALL.filter((d) => d !== '2026-06-02')
        st.ver = (c, d) => (d === '2026-11-24' ? 2 : 1)
        let r = await saveCot('t', '133741', opt({ timeGrace: BIG_GRACE })) //各年皆開放而重取(不依執行之日期)
        assert.strictEqual(r.status, 'anomaly')
        assert.deepStrictEqual(r.notInResponse.map((a) => [a.unit, a.n]), [['2026', 1]])
        assert.deepStrictEqual(r.changed.map((a) => [a.unit, a.n]), [['2026', 1]])
        let rows = await readCot(fd, 't', '133741', { dayStart: '2026-01-01' })
        assert.deepStrictEqual(rows, expect('133741', D_ALL.filter((d) => d >= '2026'), (c, d) => (d === '2026-11-24' ? 2 : 1)))
        assert.ok(rows.some((x) => x.date === '2026-06-02'))
    })

    it('V8 H1 回應不完整(某年之列數少於各年列數之查詢所示)不當成功: 該年失敗(kind為invalid)、不寫、不覆蓋既有之檔; 他年照常', async function() {
        //首次存檔: 2025之回應只有前10週
        st.rows = (rq, rows) => {
            let n = 0
            return rows.filter((x) => !x.report_date_as_yyyy_mm_dd.startsWith('2025') || n++ < 10)
        }
        let r = await saveCot('t', '133741', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind, f.request]), [['2025', 'invalid', null]]) //各年列數與列之請求共同判定: 不帶request
        assert.ok(!fs.existsSync(unitFile(fd, 't', '133741', '2025', 'head.json')))
        assert.deepStrictEqual(r.added.map((a) => a.unit), ['2024', '2026'])
        //既有之檔: 重取之年之回應不完整時保留舊檔
        delete st.rows
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let before = fs.readFileSync(unitFile(fd, 't', '133741', '2026', 'body.gz'))
        st.rows = (rq, rows) => rows.filter((x) => x.report_date_as_yyyy_mm_dd < '2026-10-01')
        let r2 = await saveCot('t', '133741', opt({ timeGrace: BIG_GRACE })) //各年皆開放而重取(不依執行之日期)
        assert.deepStrictEqual(r2.failed.map((f) => [f.unit, f.kind]), [['2026', 'invalid']])
        assert.ok(fs.readFileSync(unitFile(fd, 't', '133741', '2026', 'body.gz')).equals(before))
        //來源截斷每頁筆數(要100回60): 依列數之核對攔下
        delete st.rows
        let fd2 = path.join(fd, 'cap')
        st.rows = (rq, rows) => rows.slice(0, 60)
        let r3 = await saveCot('t', '133741', opt({ timeGrace: 0, fdData: fd2, limit: 100 }))
        assert.ok(r3.failed.length > 0)
        assert.ok(r3.failed.every((f) => f.kind === 'invalid'))
        //各年列數缺某年(缺值不當成零)而回應有該年之列: 無從核對是否取完, 該年失敗且不寫; 下載亦失敗
        delete st.rows
        let fd3 = path.join(fd, 'nocount')
        st.years = (rq, arr) => arr.filter((a) => a.y !== '2025')
        let r4 = await saveCot('t', '133741', opt({ timeGrace: 0, fdData: fd3 }))
        assert.deepStrictEqual(r4.failed.map((f) => [f.unit, f.kind]), [['2025', 'invalid']])
        assert.deepStrictEqual(r4.added.map((a) => a.unit), ['2024', '2026'])
        assert.ok(!fs.existsSync(unitFile(fd3, 't', '133741', '2025', 'head.json')))
        assert.strictEqual(await downloadCot('133741', '2024-01-01', '2026-12-31', { endpoint: sv.base, timeRequestGap: 0 }), undefined)
    })

    it('V9 分頁: 每頁筆數(opt.limit)小於期間之列數時依報告日續取(下一頁自前一頁末列之報告日起, 跨頁重複之識別略過), 結果與一頁取完者相同', async function() {
        let r = await saveCot('t', '133741', opt({ limit: 100, timeGrace: 0 }))
        assert.deepStrictEqual(r.failed, [])
        let reqs = rowsReqs(st)
        assert.strictEqual(reqs.length, 2)
        assert.strictEqual(reqs[0], '2024-01-01~2026-12-31')
        assert.ok(/^2025-\d{2}-\d{2}~2026-12-31$/.test(reqs[1]), reqs[1])
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), expect('133741', D_ALL))
    })

    it('V10 代號於資料集無任何列: failed之kind為marketNotFound(不當成已是最新), 不建任何檔; 各年列數之請求失敗: 該輪失敗且不動既有之檔', async function() {
        let r = await saveCot('t', '999999', opt())
        assert.strictEqual(r.status, 'failed')
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind]), [[null, 'marketNotFound']])
        assert.ok(!fs.existsSync(path.join(fd, 't', 'cftc', 'tff', '999999')))
        await saveCot('t', '133741', opt({ timeGrace: 0 }))
        let before = fs.readFileSync(unitFile(fd, 't', '133741', '2026', 'body.gz'))
        st.over = (rq, kind) => (kind === 'years' ? { status: 500, body: 'x' } : undefined)
        let r2 = await saveCot('t', '133741', opt({ timeGrace: 0, retryTimes: 1 }))
        assert.deepStrictEqual(r2.failed.map((f) => [f.unit, f.kind, f.httpStatus, f.request]), [[null, 'httpError', 500, 1]])
        assert.ok(fs.readFileSync(unitFile(fd, 't', '133741', '2026', 'body.gz')).equals(before))
    })

    it('V11 opt.refetchRecent重取最近之年(偵測來源之修訂, 計入changed); opt.dayStart、opt.dayEnd決定存哪些年, readCot依其裁切', async function() {
        await saveCot('t', '133741', opt({ timeGrace: 0, dayStart: '2025-06-01' }))
        assert.ok(!fs.existsSync(unitFile(fd, 't', '133741', '2024', 'head.json')))
        assert.ok(fs.existsSync(unitFile(fd, 't', '133741', '2025', 'head.json'))) //存完整之年
        st.ver = (c, d) => (d === '2025-05-06' ? 3 : 1)
        st.log.length = 0
        let r = await saveCot('t', '133741', opt({ timeGrace: 0, dayStart: '2025-06-01', refetchRecent: 2 }))
        assert.deepStrictEqual(rowsReqs(st), ['2025-01-01~2026-12-31'])
        assert.deepStrictEqual(r.changed.map((a) => [a.unit, a.n]), [['2025', 1]])
        let rows = await readCot(fd, 't', '133741', { dayStart: '2025-05-01', dayEnd: '2025-05-31' })
        assert.deepStrictEqual(rows, expect('133741', ['2025-05-06', '2025-05-13', '2025-05-20', '2025-05-27'], (c, d) => (d === '2025-05-06' ? 3 : 1)))
        assert.deepStrictEqual(await readCot(fd, 't', '146021'), []) //資料夾不存在
    })

    it('V12 代號含\'+\'者之資料夾為\'+\'換為\'_\'; 資料集tffCombined存於另一資料夾並請求其資料集代號', async function() {
        st.codes = ['133741', '12460+']
        let r = await saveCot('t', '12460+', opt({ timeGrace: 0 }))
        assert.deepStrictEqual(r.failed, [])
        assert.ok(fs.existsSync(unitFile(fd, 't', '12460_', '2026', 'body.gz')))
        assert.deepStrictEqual(await readCot(fd, 't', '12460+'), expect('12460+', D_ALL))
        st.log.length = 0
        await saveCot('t', '133741', opt({ timeGrace: 0, dataset: 'tffCombined' }))
        assert.ok(st.log.every((x) => x.ds === 'yw9f-hn96'))
        assert.ok(fs.existsSync(path.join(fd, 't', 'cftc', 'tffCombined', '133741', '2026.body.gz')))
        assert.deepStrictEqual(await readCot(fd, 't', '133741', { dataset: 'tffCombined' }), expect('133741', D_ALL))
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), []) //tff之資料夾無檔
    })

    it('V13 同一代號之兩個存檔並行: 依資料夾互斥依序執行, 兩者皆成功且結果一致', async function() {
        let [a, b] = await Promise.allSettled([saveCot('t', '133741', opt({ timeGrace: 0 })), saveCot('t', '133741', opt({ timeGrace: 0 }))])
        assert.strictEqual(a.status, 'fulfilled')
        assert.strictEqual(b.status, 'fulfilled')
        assert.deepStrictEqual(a.value.failed, [])
        assert.deepStrictEqual(b.value.failed, [])
        assert.strictEqual(a.value.nSaved + b.value.nSaved, 3)
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), expect('133741', D_ALL))
    })

    it('V14 syncCot: run立即執行一輪(onTrace之syncRun、unit、syncDone), stop後不再呼叫觀察回調; 建立時之參數無效即同步拋錯而不請求', async function() {
        let stop = stopAtSyncDone(1) //w-dwdata-source之測試輔助: 於第1個syncDone之回調內同步停止
        let sc = stop.bind(syncCot('t', '133741', opt({ timeGrace: 0, timeSyncInterval: 3600000, onTrace: stop.onTrace })))
        sc.run()
        let e = await stop.done
        let evs = stop.events
        assert.strictEqual(e.n, 1)
        assert.strictEqual(e.status, 'saved')
        assert.strictEqual(evs[0].type, 'syncRun')
        assert.ok(evs.some((x) => x.type === 'unit' && x.unit === '2025' && x.state === 'saved'))
        let n = evs.length
        sc.stop()
        assert.strictEqual(evs.length, n)
        assert.deepStrictEqual(await readCot(fd, 't', '133741'), expect('133741', D_ALL))
        st.log.length = 0
        assert.throws(() => syncCot('t', '133741', opt({ dayStart: 'x' })), /^Error: invalid opt\.dayStart: must be a date string YYYY-MM-DD$/)
        assert.throws(() => syncCot('t', 'BTC', opt()), /^Error: invalid code: must be a 6-character CFTC contract market code$/)
        assert.strictEqual(st.log.length, 0)
    })

    it('V15 真實回應(芝商所比特幣期貨2026-07之4週, 含被遮蔽之欄與尾端空白之交易所代號)之存讀往返: 與rawToRow(原列)逐值相同', async function() {
        let real = JSON.parse(fs.readFileSync(path.resolve('test/fixtures/raw_133741_20260701_0731.json'), 'utf8'))
        st.over = (rq, kind) => {
            if (kind === 'years') {
                return json([{ y: '2026', n: '4' }])
            }
            return json(real)
        }
        let r = await saveCot('t', '133741', opt({ dayStart: '2026-01-01' }))
        assert.deepStrictEqual(r.failed, [])
        let rows = await readCot(fd, 't', '133741')
        assert.deepStrictEqual(rows, real.map((x) => withRelease(rawToRow(x))))
        assert.strictEqual(rows[0].exchange, 'CME')
        assert.strictEqual(rows[0].tradersDealerSpread, null)
    })

    //2025年最後一份報告(2025-12-30)之估算公布時刻為2026-01-05T20:30Z; 加預設timeGrace(60日)之界線為2026-03-06T20:30Z
    //runAt, 以注入之牆鐘(間隔與逾時沿用真時鐘)執行一輪saveCot之同一組設定; evs收集單位之事件
    let runAt = async (wall, o = {}, evs = []) => {
        let s = readSaveSettings('saveCot', 't', '133741', opt({ ...o, onTrace: (e) => evs.push(e) }), false)
        let timers = { now: () => wall.t, mono: realTimers.mono, sleep: realTimers.sleep, timeout: realTimers.timeout, cancel: realTimers.cancel }
        let adapter = makeCotAdapter(DATASETS[s.dataset], { kind: 'code', code: s.code }, s.limit)
        return runSave([{ adapter, datasets: ['cot'] }], { root: path.resolve(s.fdData, 't'), endpoints: { cftc: s.endpoint }, from: s.dayStart, to: s.dayEnd, ...s.rf, run: s.run, timers })
    }
    let at = (s) => ({ t: Date.parse(s) })
    let headOf = (y, root = fd) => JSON.parse(fs.readFileSync(unitFile(root, 't', '133741', y, 'head.json'), 'utf8'))

    it('V16 界線(該年最後一份報告之估算公布時刻+timeGrace)之前存過而界線之後才再執行者, 該年仍重取一次: 補上其後公布之週; 之後不再重取', async function() {
        st.dates = tuesdays('2024-01-02', '2025-12-23') //2025-12-30尚未公布
        let r1 = await runAt(at('2026-01-02T12:00:00Z'))
        assert.deepStrictEqual(r1.failed, [])
        assert.deepStrictEqual(r1.added.map((a) => [a.unit, a.n]), [['2024', 53], ['2025', 51]])
        st.dates = tuesdays('2024-01-02', '2026-05-26')
        st.log.length = 0
        let r2 = await runAt(at('2026-06-02T12:00:00Z'))
        assert.deepStrictEqual(rowsReqs(st), ['2025-01-01~2026-12-31'])
        assert.deepStrictEqual(r2.added.map((a) => [a.unit, a.n]), [['2025', 1], ['2026', 21]])
        st.log.length = 0
        let r3 = await runAt(at('2026-06-09T12:00:00Z'))
        assert.deepStrictEqual(rowsReqs(st), ['2026-01-01~2026-12-31'])
        assert.strictEqual(r3.nSkipped, 2)
        assert.ok((await readCot(fd, 't', '133741')).some((x) => x.date === '2025-12-30'))
    })

    it('V17 界線之後之確認重取: 內容不變者只更新表頭(事件refreshed、本體不寫), 其後不再重取; 界線之前寫下之unconfirmed記號亦確認一次, 來源有資料即存入', async function() {
        st.dates = tuesdays('2024-01-02', '2025-12-30')
        await runAt(at('2026-01-06T12:00:00Z'))
        let mt = fs.statSync(unitFile(fd, 't', '133741', '2025', 'body.gz')).mtimeMs
        let evs = []
        st.log.length = 0
        let r2 = await runAt(at('2026-06-02T12:00:00Z'), {}, evs)
        assert.deepStrictEqual(rowsReqs(st), ['2025-01-01~2026-12-31'])
        assert.ok(evs.some((e) => e.type === 'unit' && e.unit === '2025' && e.state === 'refreshed'), JSON.stringify(evs.filter((e) => e.type === 'unit')))
        assert.strictEqual(r2.nUnchanged, 1)
        assert.strictEqual(headOf('2025').fetchedAt, '2026-06-02T12:00:00.000Z')
        assert.strictEqual(fs.statSync(unitFile(fd, 't', '133741', '2025', 'body.gz')).mtimeMs, mt)
        st.log.length = 0
        await runAt(at('2026-06-09T12:00:00Z'))
        assert.ok(!rowsReqs(st).some((s) => s.startsWith('2025')), rowsReqs(st).join('|'))
        //記號: 首次時2025無任何列
        let fd2 = path.join(fd, 'mark')
        st.dates = tuesdays('2024-01-02', '2024-12-31')
        let m1 = await runAt(at('2026-01-02T12:00:00Z'), { fdData: fd2 })
        assert.strictEqual(m1.nMarked, 1)
        assert.strictEqual(headOf('2025', fd2).state, 'unconfirmed')
        st.dates = tuesdays('2024-01-02', '2025-12-30')
        let m2 = await runAt(at('2026-06-02T12:00:00Z'), { fdData: fd2 })
        assert.deepStrictEqual(m2.added.map((a) => [a.unit, a.n]), [['2025', 52]])
        assert.strictEqual(headOf('2025', fd2).state, 'data')
        //界線之後仍無列者: 記號之表頭更新, 其後略過且仍回報missing, 不再每輪重取; recheckMissing仍可重驗
        let fd3 = path.join(fd, 'still')
        st.dates = tuesdays('2024-01-02', '2024-12-31')
        await runAt(at('2026-01-02T12:00:00Z'), { fdData: fd3 })
        await runAt(at('2026-06-02T12:00:00Z'), { fdData: fd3 })
        assert.deepStrictEqual([headOf('2025', fd3).state, headOf('2025', fd3).fetchedAt], ['unconfirmed', '2026-06-02T12:00:00.000Z'])
        st.log.length = 0
        let k3 = await runAt(at('2026-06-09T12:00:00Z'), { fdData: fd3 })
        assert.ok(!rowsReqs(st).some((s) => s.startsWith('2025')), rowsReqs(st).join('|'))
        assert.deepStrictEqual(k3.missing, [{ dataset: 'cot', unit: '2025' }])
        st.log.length = 0
        await runAt(at('2026-06-10T12:00:00Z'), { fdData: fd3, recheckMissing: true })
        assert.ok(rowsReqs(st).some((s) => s.startsWith('2025')), rowsReqs(st).join('|'))
    })

    it('V18 一個查詢供數年時, 各年之表頭取得時刻為該查詢送出之時刻: 處理中跨過界線者, 其後之年不誤記為界線之後取得(下一輪仍重取)', async function() {
        st.dates = tuesdays('2024-01-02', '2025-12-30')
        let wall = at('2026-01-05T20:00:00Z') //timeGrace為0時之界線(2026-01-05T20:30Z)之前
        st.over = (rq, kind) => {
            if (kind === 'rows') {
                wall.t = Date.parse('2026-01-06T00:00:00Z') //回應處理時已過界線
            }
            return undefined
        }
        await runAt(wall, { timeGrace: 0 })
        assert.strictEqual(headOf('2025').fetchedAt, '2026-01-05T20:00:00.000Z')
        delete st.over
        st.log.length = 0
        await runAt(at('2026-01-07T00:00:00Z'), { timeGrace: 0 })
        assert.ok(rowsReqs(st).some((s) => s.startsWith('2025-01-01~')), rowsReqs(st).join('|'))
    })

    it('V19 開放中之年而來源少了已存之週(notInResponse): 表頭之取得時刻不前進, 界線之後仍每輪重取並回報, 舊列保留', async function() {
        st.dates = tuesdays('2024-01-02', '2025-12-30')
        await runAt(at('2026-01-06T12:00:00Z'))
        st.dates = st.dates.filter((d) => d !== '2025-06-03')
        for (let day of ['2026-06-02', '2026-06-09']) {
            st.log.length = 0
            let r = await runAt(at(`${day}T12:00:00Z`))
            assert.deepStrictEqual([r.status, r.notInResponse.map((a) => [a.unit, a.n])], ['anomaly', [['2025', 1]]], day)
            assert.ok(rowsReqs(st).some((s) => s.startsWith('2025-01-01~')), day)
            assert.strictEqual(headOf('2025').fetchedAt, '2026-01-06T12:00:00.000Z', day)
        }
        assert.ok((await readCot(fd, 't', '133741')).some((x) => x.date === '2025-06-03'))
    })

    it('V20 今年已有存檔而來源整年無今年之資料: 記入notInResponse(原有之週數)、status為anomaly, 不計入nPending, 舊檔不動', async function() {
        let mine = tuesdays(`${THIS_YEAR}-01-01`, `${THIS_YEAR}-01-15`) //3列(每7日一列)
        let last = tuesdays(`${THIS_YEAR - 1}-01-01`, `${THIS_YEAR - 1}-01-22`)
        let o = opt({ timeGrace: 0, dayStart: `${THIS_YEAR - 1}-01-01`, dayEnd: `${THIS_YEAR}-12-31` })
        st.dates = [...last, ...mine]
        let r1 = await saveCot('t', '133741', o)
        assert.deepStrictEqual(r1.added.map((a) => [a.unit, a.n]), [[String(THIS_YEAR - 1), 4], [String(THIS_YEAR), 3]])
        let files = ['body.gz', 'head.json'].map((ext) => unitFile(fd, 't', '133741', String(THIS_YEAR), ext))
        let before = files.map((fp) => fs.readFileSync(fp))
        st.dates = last
        let evs = []
        let r2 = await saveCot('t', '133741', { ...o, onTrace: (e) => evs.push(e) })
        assert.strictEqual(r2.status, 'anomaly')
        assert.deepStrictEqual(r2.notInResponse, [{ source: 'cftc', report: 'tff/133741', unit: String(THIS_YEAR), n: 3 }])
        assert.strictEqual(r2.nPending, 0)
        assert.deepStrictEqual(r2.failed, [])
        assert.ok(evs.some((e) => e.type === 'unit' && e.unit === String(THIS_YEAR) && e.state === 'notInResponse'))
        for (let [i, fp] of files.entries()) {
            assert.ok(fs.readFileSync(fp).equals(before[i]), path.basename(fp))
        }
        assert.strictEqual((await readCot(fd, 't', '133741', { dayStart: `${THIS_YEAR}-01-01` })).length, 3)
    })

    it('V21 已過界線之年只剩本體(本體仍可解析): 來源無該年之資料時記入failed(kind為unrepaired)且原檔不動; 來源有資料但少了已存之週時補回表頭並保留舊列, 其後各輪仍重取並回報', async function() {
        let o = opt({ timeGrace: 0, dayEnd: '2026-06-30' })
        await saveCot('t', '133741', o)
        let fpBody = unitFile(fd, 't', '133741', '2025', 'body.gz')
        let fpHead = unitFile(fd, 't', '133741', '2025', 'head.json')
        let body = fs.readFileSync(fpBody)
        fs.rmSync(fpHead)
        st.dates = D_ALL.filter((d) => !d.startsWith('2025'))
        let r = await saveCot('t', '133741', o)
        assert.strictEqual(r.status, 'failed')
        assert.deepStrictEqual(r.failed.map((f) => [f.unit, f.kind]), [['2025', 'unrepaired']])
        assert.deepStrictEqual(r.notInResponse, [])
        assert.ok(fs.readFileSync(fpBody).equals(body))
        assert.ok(!fs.existsSync(fpHead))
        //來源有該年之資料而少一週
        st.dates = D_ALL.filter((d) => d !== '2025-06-03')
        for (let i of [1, 2, 3]) {
            st.log.length = 0
            let k = await saveCot('t', '133741', o)
            assert.strictEqual(k.status, 'anomaly', `第${i}輪`)
            assert.deepStrictEqual(k.notInResponse.map((a) => [a.unit, a.n]), [['2025', 1]], `第${i}輪`)
            assert.ok(rowsReqs(st).some((s) => s.startsWith('2025-01-01~')), `第${i}輪`)
        }
        assert.ok((await readCot(fd, 't', '133741')).some((x) => x.date === '2025-06-03'))
        //來源補齊後恢復正常: 其後略過該年
        st.dates = D_ALL
        let r5 = await saveCot('t', '133741', o)
        assert.deepStrictEqual([r5.failed, r5.notInResponse], [[], []])
        st.log.length = 0
        await saveCot('t', '133741', o)
        assert.ok(!rowsReqs(st).some((s) => s.startsWith('2025')), rowsReqs(st).join('|'))
    })

    it('V22 以不同寫法指向同一資料夾之兩個存檔並行(Windows之大小寫不同; 其他平台為同一寫法): 依序執行, 後者於前者完成後才請求; 不同資料夾者可同時進行', async function() {
        //兩個來源各一台伺服器(不同主機鍵, 節制不使其排隊); 每個回應延後, 使並行者之請求必然重疊
        let sv2 = await createFakeServer(() => undefined)
        try {
            let now = 0
            let max = 0
            let slow = (route) => async (rq) => {
                now++
                max = Math.max(max, now)
                await new Promise((resolve) => setTimeout(resolve, 60))
                now--
                return route(rq)
            }
            let route = socrata(st)
            sv.setRoute(slow(route))
            sv2.setRoute(slow(route))
            let both = async (fdA, nmA, fdB, nmB) => {
                max = 0
                let rs = await Promise.all([
                    saveCot(nmA, '133741', opt({ timeGrace: 0, fdData: fdA })),
                    saveCot(nmB, '133741', opt({ timeGrace: 0, fdData: fdB, endpoint: sv2.base })),
                ])
                assert.deepStrictEqual(rs.map((r) => r.failed), [[], []])
                return max
            }
            let vary = (s) => (process.platform === 'win32' ? s.toUpperCase() : s)
            assert.strictEqual(await both(path.join(fd, 'sub'), 'btc', path.join(fd, vary('sub')), 'btc'), 1, '資料根目錄')
            assert.strictEqual(await both(path.join(fd, 'one'), 'btc', path.join(fd, 'one'), vary('btc')), 1, '資料名稱')
            assert.strictEqual(await both(path.join(fd, 'p'), 'btc', path.join(fd, 'q'), 'btc'), 2, '對照: 不同資料夾')
            assert.deepStrictEqual(await readCot(path.join(fd, 'sub'), 'btc', '133741'), expect('133741', D_ALL))
        }
        finally {
            sv.setRoute(socrata(st))
            await sv2.close()
        }
    })

    it('V23 syncCot: 於syncDone之回調內呼叫run()者立即開新一輪; stop()後前一輪未結束時再run()者, 於其結束後立即開始, 不並行', async function() {
        let evs = []
        let sc = null
        let done = null
        let until = (n) => new Promise((resolve) => {
            done = (e) => {
                if (e.n === n) {
                    sc.stop()
                    resolve(e)
                }
            }
        })
        let onTrace = (e) => {
            if (!e.type.startsWith('sync')) {
                return
            }
            evs.push([e.type, e.n])
            if (e.type === 'syncDone') {
                if (e.n === 1) {
                    sc.run()
                }
                done(e)
            }
        }
        let o = opt({ timeGrace: 0, timeSyncInterval: 3600000, onTrace })
        sc = syncCot('t', '133741', o)
        let p = until(2)
        sc.run()
        try {
            assert.strictEqual((await p).status, 'upToDate')
            assert.deepStrictEqual(evs, [['syncRun', 1], ['syncDone', 1], ['syncRun', 2], ['syncDone', 2]])
        }
        finally {
            sc.stop()
        }
        //前一輪扣於第一個請求時停止並再run
        evs.length = 0
        let running = 0
        let max = 0
        let hit = null
        let first = new Promise((resolve) => {
            hit = resolve
        })
        let release = null
        let gate = new Promise((resolve) => {
            release = resolve
        })
        let route = socrata(st)
        sv.setRoute(async (rq) => {
            running++
            max = Math.max(max, running)
            hit()
            await gate
            running--
            return route(rq)
        })
        sc = syncCot('u', '133741', opt({ timeGrace: 0, timeSyncInterval: 3600000, onTrace }))
        try {
            sc.run()
            await first
            sc.stop()
            let p2 = until(2)
            sc.run()
            assert.deepStrictEqual(evs, [['syncRun', 1]])
            release()
            assert.strictEqual((await p2).status, 'saved')
            assert.deepStrictEqual(evs, [['syncRun', 1], ['syncRun', 2], ['syncDone', 2]])
            assert.strictEqual(max, 1)
        }
        finally {
            release()
            sc.stop()
            sv.setRoute(socrata(st))
        }
        assert.deepStrictEqual(await readCot(fd, 'u', '133741'), expect('133741', D_ALL))
    })

})

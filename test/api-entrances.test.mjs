import assert from 'assert'
import fs from 'fs'
import path from 'path'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import { createFakeServer } from 'w-dwdata-source/test/tools/fakeServer.mjs'
import { install, uninstall } from 'w-dwdata-source/test/tools/netGuard.mjs'
import { resetGates } from 'w-dwdata-source/test/tools/resetGates.mjs'
import { runRead } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { makeCotAdapter, DATASET } from '../src/cotAdapter.mjs'
import { DATASETS } from '../src/datasets.mjs'
import { readSaveSettings } from '../src/opts.mjs'
import { socrata } from './tools/socrata.mjs'
import WDwdataCftc from '../src/WDwdataCftc.mjs'


//規格: sgud/rule/rulebook.md 之 CF-OPT(參數之檢測; dspec〈輸入參數之檢測機制〉K2、K3、K9、V4、V5、V11、V16、V17、V19、V20, §11第655、656、660行)
//各入口之參數無效時: Promise之入口reject、syncCot(工廠)同步拋, 先於任何連網、建夾、寫檔(V17), 訊息依V19且不帶輸入值(V20)


let ROOT = path.resolve('test/_tmp/api-entrances')
let SECRET = 'SECRET-VALUE-9'
let FULL_SPACE = String.fromCharCode(0x3000) //全形空白
let w = WDwdataCftc()


describe('api-entrances', function() {

    let sv = null
    let st = {}

    before(async function() {
        install()
        sv = await createFakeServer(socrata(st))
    })

    beforeEach(function() {
        st.log = []
        resetGates()
        fs.rmSync(ROOT, { recursive: true, force: true })
    })

    after(async function() {
        await sv.close()
        let v = uninstall()
        fs.rmSync(ROOT, { recursive: true, force: true })
        assert.deepStrictEqual(v, [], '不得連出本機')
    })

    //rejectsWith, Promise之入口reject固定訊息(或同步之入口拋錯)且訊息不含輸入值; 不得有任何請求與建夾
    let rejectsWith = async (fn, re, tag) => {
        let err = null
        try {
            await fn()
        }
        catch (e) {
            err = e
        }
        assert.ok(err !== null, `${tag}: 應拒絕`)
        assert.ok(re.test(err.message), `${tag}: ${err.message}`)
        assert.ok(!err.message.includes(SECRET), `${tag}: 訊息不得含輸入值`)
        assert.strictEqual(st.log.length, 0, `${tag}: 不得連網`)
        assert.ok(!fs.existsSync(ROOT), `${tag}: 不得建夾`)
    }

    let base = () => ({ endpoint: sv.base, fdData: ROOT, timeRequestGap: 0 })

    it('E1 入口: WDwdataCftc()回傳六個函數, 每次呼叫回傳新物件; 入口之Promise類拒絕時為reject(不同步拋), syncCot為同步拋', async function() {
        let a = WDwdataCftc()
        let b = WDwdataCftc()
        assert.deepStrictEqual(Object.keys(a), ['downloadCot', 'saveCot', 'syncCot', 'readCot', 'listMarkets', 'getRelease'])
        assert.notStrictEqual(a, b)
        for (let k of ['downloadCot', 'saveCot', 'readCot', 'listMarkets']) {
            let p = null
            assert.doesNotThrow(() => {
                p = a[k](SECRET, SECRET, SECRET, 5)
            }, k)
            await assert.rejects(p, k)
        }
        assert.throws(() => a.syncCot('a/b', '133741', {}), /^Error: invalid name: /)
    })

    it('E2 downloadCot之一般參數(K2): market、dateStart必給且合格, dateEnd給了須合格且不早於dateStart', async function() {
        let cases = [
            [() => w.downloadCot(SECRET, '2026-01-01', null, base()), /^invalid market: must be a 6-character CFTC contract market code or a market_and_exchange_names$/],
            [() => w.downloadCot(undefined, '2026-01-01', null, base()), /^invalid market: /],
            [() => w.downloadCot('133741', SECRET, null, base()), /^invalid dateStart: must be a date string YYYY-MM-DD$/],
            [() => w.downloadCot('133741', undefined, null, base()), /^invalid dateStart: /],
            [() => w.downloadCot('133741', '2026-02-30', null, base()), /^invalid dateStart: /],
            [() => w.downloadCot('133741', '2026-01-01', SECRET, base()), /^invalid dateEnd: must be a date string YYYY-MM-DD$/],
            [() => w.downloadCot('133741', '2026-01-02', '2026-01-01', base()), /^invalid dateEnd: must be a date string YYYY-MM-DD not earlier than dateStart$/],
        ]
        for (let [i, [fn, re]] of cases.entries()) {
            await rejectsWith(fn, re, `case ${i}`)
        }
    })

    it('E3 saveCot、syncCot、readCot之一般參數: name(路徑之一段)、code(6個英數字或加號)、fdData(readCot)', async function() {
        for (let nm of [undefined, '', 'a/b', '..', 'a\\b', `${SECRET}\n`]) {
            await rejectsWith(() => w.saveCot(nm, '133741', base()), /^invalid name: /, `save name ${JSON.stringify(nm)}`)
            await rejectsWith(() => w.readCot(ROOT, nm, '133741'), /^invalid name: /, `read name ${JSON.stringify(nm)}`)
            assert.throws(() => w.syncCot(nm, '133741', base()), /^Error: invalid name: /)
        }
        for (let c of [undefined, SECRET, '13374', '1337411', 'BITCOIN - CHICAGO MERCANTILE EXCHANGE']) {
            await rejectsWith(() => w.saveCot('t', c, base()), /^invalid code: must be a 6-character CFTC contract market code$/, `save code ${c}`)
            await rejectsWith(() => w.readCot(ROOT, 't', c), /^invalid code: /, `read code ${c}`)
        }
        for (let f of [undefined, '', 5, `a${String.fromCharCode(0)}b`]) {
            await rejectsWith(() => w.readCot(f, 't', '133741'), /^invalid fdData: /, `read fdData ${JSON.stringify(f)}`)
        }
        //只含空白之名稱(半形、全形)
        for (let nm of ['  ', FULL_SPACE]) {
            await rejectsWith(() => w.saveCot(nm, '133741', base()), /^invalid name: must be a non-blank string$/, `save name ${JSON.stringify(nm)}`)
            await rejectsWith(() => w.readCot(ROOT, nm, '133741'), /^invalid name: must be a non-blank string$/, `read name ${JSON.stringify(nm)}`)
        }
    })

    it('E10 資料根目錄為純空白(半形、全形)或含純空白之路徑段者: 存檔、同步、讀取皆於連網與建夾之前拒絕, 訊息指明該參數', async function() {
        for (let f of ['  ', FULL_SPACE]) {
            await rejectsWith(() => w.saveCot('t', '133741', { ...base(), fdData: f }), /^invalid opt\.fdData: must be a non-blank string$/, `save ${JSON.stringify(f)}`)
            assert.throws(() => w.syncCot('t', '133741', { ...base(), fdData: f }), /^Error: invalid opt\.fdData: must be a non-blank string$/)
            await rejectsWith(() => w.readCot(f, 't', '133741'), /^invalid fdData: must be a non-blank string$/, `read ${JSON.stringify(f)}`)
        }
        for (let seg of [' ', FULL_SPACE]) {
            let f = `${ROOT}/${seg}/x`
            await rejectsWith(() => w.saveCot('t', '133741', { ...base(), fdData: f }), /^invalid opt\.fdData: must not contain a blank path segment$/, `save seg ${JSON.stringify(seg)}`)
            assert.throws(() => w.syncCot('t', '133741', { ...base(), fdData: f }), /^Error: invalid opt\.fdData: must not contain a blank path segment$/)
            await rejectsWith(() => w.readCot(f, 't', '133741'), /^invalid fdData: must not contain a blank path segment$/, `read seg ${JSON.stringify(seg)}`)
        }
    })

    it('E11 寫入之資料根目錄於Windows含保留裝置名(不含副檔名)或以點、空白結尾之段者: 存檔與同步於連網與建夾之前拒絕; 只供讀取之fdData不檢(資料夾不存在即空陣列)', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        for (let seg of ['con', 'NUL', 'com1', 'x.', 'x ']) {
            for (let f of [`${ROOT}/${seg}`, `${ROOT}/${seg}/y`]) {
                await rejectsWith(() => w.saveCot('t', '133741', { ...base(), fdData: f }), /^invalid opt\.fdData: must not contain a name that is reserved on Windows or ends with a dot or space$/, `save ${JSON.stringify(seg)}`)
                assert.throws(() => w.syncCot('t', '133741', { ...base(), fdData: f }), /^Error: invalid opt\.fdData: must not contain a name that is reserved on Windows or ends with a dot or space$/)
                assert.deepStrictEqual(await w.readCot(f, 't', '133741'), [], `read ${JSON.stringify(seg)}`)
            }
        }
        assert.strictEqual(st.log.length, 0)
    })

    it('E13 readCot: fdData合格而由工作目錄組成之資料根目錄不合格者(工作目錄含純空白之段), 底層拒絕之訊息以本函數之參數名回報(底層支援ctx.rootName者)', async function() {
        //只以替身改變process.cwd之回傳, 不切換工作目錄亦不建此類資料夾; 期望值取自直接以同一名稱呼叫所裝底層之結果: 不支援rootName之版本為ctx.root, 支援者為fdData
        let bad = path.join(ROOT, ' ', 'y')
        let want = null
        await assert.rejects(runRead(makeCotAdapter(DATASETS.tff, { kind: 'code', code: '133741' }, 5000), { root: path.join(bad, 'd', 't'), rootName: 'fdData', from: null, to: null, dataset: DATASET, codes: null }), (err) => {
            want = err.message
            return /^invalid (fdData|ctx\.root): must not contain a blank path segment$/.test(want)
        })
        let cwd = process.cwd
        let p
        process.cwd = () => bad
        try {
            p = w.readCot('./d', 't', '133741')
        }
        finally {
            process.cwd = cwd
        }
        await assert.rejects(p, { message: want })
    })

    it('E12 opt.proxy只對會連網之函數有意義: 存檔、同步、下載與市場一覽給了即拒(E5); readCot不讀此選項, 給了不影響結果', async function() {
        assert.deepStrictEqual(await w.readCot(ROOT, 't', '133741', { proxy: SECRET }), [])
        let r = await w.saveCot('t', '133741', { ...base(), dayStart: '2026-01-01', dayEnd: '2026-12-31' })
        assert.deepStrictEqual(r.failed, [])
        let rows = await w.readCot(ROOT, 't', '133741')
        assert.ok(rows.length > 0)
        assert.deepStrictEqual(await w.readCot(ROOT, 't', '133741', { proxy: SECRET }), rows)
    })

    it('E4 opt本身(V4): 給了而非一般物件(陣列、函數、數字、字串、Map、類別實例)即拒\'invalid opt: must be a readable object\'; undefined與null視為未給', async function() {
        class K {}
        for (let o of [[], () => {}, 5, 'x', new Map(), new K()]) {
            await rejectsWith(() => w.saveCot('t', '133741', o), /^invalid opt: must be a readable object$/, `save ${typeof o}`)
            await rejectsWith(() => w.downloadCot('133741', '2026-01-01', null, o), /^invalid opt: must be a readable object$/, `dl ${typeof o}`)
            await rejectsWith(() => w.listMarkets(o), /^invalid opt: must be a readable object$/, `mk ${typeof o}`)
            await rejectsWith(() => w.readCot(ROOT, 't', '133741', o), /^invalid opt: must be a readable object$/, `read ${typeof o}`)
            assert.throws(() => w.syncCot('t', '133741', o), /^Error: invalid opt: must be a readable object$/)
        }
        assert.deepStrictEqual(await w.readCot(ROOT, 't', '133741', null), [])
        assert.deepStrictEqual(await w.readCot(ROOT, 't', '133741', undefined), [])
    })

    it('E5 嚴格鍵(§11第655、656、660行): opt.proxy給了即拒; opt.dataset、opt.endpoint(帳密、查詢、#、非http)、opt.fdData、opt.dayStart、opt.dayEnd(含早於起日)、opt.refetchDays、opt.refetchRecent、opt.recheckMissing、opt.like給了而無效即拒, 不改用預設', async function() {
        let saves = [
            [{ proxy: SECRET }, /^invalid opt\.proxy: must be absent/],
            [{ proxy: '' }, /^invalid opt\.proxy: /],
            [{ dataset: SECRET }, /^invalid opt\.dataset: must be one of 'tff', 'tffCombined'$/],
            [{ dataset: 'constructor' }, /^invalid opt\.dataset: /],
            [{ endpoint: `http://u:${SECRET}@127.0.0.1/` }, /^invalid opt\.endpoint: must be an http or https URL without credentials, query, fragment or spaces$/],
            [{ endpoint: `http://127.0.0.1/?k=${SECRET}` }, /^invalid opt\.endpoint: /],
            [{ endpoint: 'http://127.0.0.1/#x' }, /^invalid opt\.endpoint: /],
            [{ endpoint: 'ftp://127.0.0.1/' }, /^invalid opt\.endpoint: /],
            [{ fdData: '' }, /^invalid opt\.fdData: /],
            [{ fdData: 5 }, /^invalid opt\.fdData: /],
            [{ dayStart: SECRET }, /^invalid opt\.dayStart: must be a date string YYYY-MM-DD$/],
            [{ dayEnd: '2026-13-01' }, /^invalid opt\.dayEnd: /],
            [{ dayStart: '2026-02-01', dayEnd: '2026-01-01' }, /^invalid opt\.dayEnd: must be a date string YYYY-MM-DD not earlier than opt\.dayStart$/],
            [{ refetchDays: [SECRET] }, /^invalid opt\.refetchDays\[0\]: must be a date string YYYY-MM-DD$/],
            [{ refetchDays: SECRET }, /^invalid opt\.refetchDays: /],
            [{ refetchRecent: -1 }, /^invalid opt\.refetchRecent: /],
            [{ recheckMissing: 'true' }, /^invalid opt\.recheckMissing: /],
        ]
        for (let [o, re] of saves) {
            await rejectsWith(() => w.saveCot('t', '133741', { ...base(), ...o }), re, `save ${Object.keys(o).join()}`)
            assert.throws(() => w.syncCot('t', '133741', { ...base(), ...o }), (err) => re.test(err.message))
        }
        for (let [o, re] of saves.slice(0, 8)) {
            await rejectsWith(() => w.downloadCot('133741', '2026-01-01', null, { ...base(), ...o }), re, `dl ${Object.keys(o).join()}`)
            await rejectsWith(() => w.listMarkets({ ...base(), ...o }), re, `mk ${Object.keys(o).join()}`)
        }
        for (let lk of ['', '%', 'A_B', 'O\'B', 'x'.repeat(65), 5, `${SECRET}%`]) {
            await rejectsWith(() => w.listMarkets({ ...base(), like: lk }), /^invalid opt\.like: must be a string of 1 to 64 letters, digits, spaces, periods, ampersands and hyphens$/, `like ${JSON.stringify(lk)}`)
        }
        for (let [o, re] of [[{ dataset: SECRET }, /^invalid opt\.dataset: /], [{ dayStart: SECRET }, /^invalid opt\.dayStart: /], [{ dayStart: '2026-02-01', dayEnd: '2026-01-01' }, /^invalid opt\.dayEnd: /]]) {
            await rejectsWith(() => w.readCot(ROOT, 't', '133741', o), re, `read ${Object.keys(o).join()}`)
        }
        //undefined與null視為未給
        let r = await w.saveCot('t', '133741', { ...base(), proxy: null, dataset: undefined, dayStart: null, dayEnd: '2026-12-31', refetchDays: null })
        assert.deepStrictEqual(r.failed, [])
    })

    it('E6 opt只讀自有屬性(V4)且每鍵只讀一次(V11): Object.prototype之同名鍵不被讀取; 存取器拋錯: 嚴格鍵即拒、執行參數改用預設', async function() {
        Object.prototype.dataset = SECRET // eslint-disable-line no-extend-native
        try {
            let r = await w.downloadCot('133741', '2026-11-01', '2026-11-30', base())
            assert.strictEqual(r.length, 4)
        }
        finally {
            delete Object.prototype.dataset
        }
        st.log.length = 0
        let thrower = () => {
            throw new Error(SECRET)
        }
        let o1 = { ...base() }
        Object.defineProperty(o1, 'dataset', { enumerable: true, get: thrower })
        await rejectsWith(() => w.downloadCot('133741', '2026-11-01', '2026-11-30', o1), /^invalid opt\.dataset: /, 'getter dataset')
        let o2 = { ...base() }
        Object.defineProperty(o2, 'retryTimes', { enumerable: true, get: thrower })
        let r2 = await w.downloadCot('133741', '2026-11-01', '2026-11-30', o2)
        assert.strictEqual(r2.length, 4)
        let n = 0
        let o3 = { ...base() }
        Object.defineProperty(o3, 'limit', { enumerable: true, get: () => (n++ === 0 ? 100 : 'bad') })
        st.log.length = 0
        await w.downloadCot('133741', '2026-11-01', '2026-11-30', o3)
        assert.strictEqual(n, 1)
        assert.strictEqual(st.log[1].limit, 100)
    })

    it('E7 執行參數(K3): 無效改用預設不拋錯; opt.debug為true時經opt.funLog警告(含鍵名與所採之預設, 不含傳入之值)', async function() {
        getOptReader.resetWarned()
        let warns = []
        let r = await w.saveCot('t', '133741', { ...base(), dayEnd: '2026-12-31', timeGrace: SECRET, retryTimes: -1, limit: 10, useShowLog: 'yes', debug: true, funLog: (...m) => warns.push(m.join(' ')) })
        assert.deepStrictEqual(r.failed, [])
        for (let k of ['timeGrace', 'retryTimes', 'limit', 'useShowLog']) {
            assert.ok(warns.some((x) => x.includes(`opt.${k}`)), `${k}: ${warns.join('|')}`)
        }
        assert.ok(warns.every((x) => !x.includes(SECRET)), warns.join('|'))
        assert.ok(warns.every((x) => x.startsWith('[w-dwdata-cftc saveCot]')), warns.join('|'))
    })

    it('E8 getRelease: 回傳 { releaseDate, releaseAt }; 無效之日期同步拋錯, 訊息不帶輸入值', function() {
        assert.deepStrictEqual(w.getRelease('2026-11-24'), { releaseDate: '2026-11-30', releaseAt: '2026-11-30T20:30:00.000Z' })
        assert.throws(() => w.getRelease(SECRET), (err) => /^invalid date: /.test(err.message) && !err.message.includes(SECRET))
    })

    it('E9 timeGrace(存檔與同步): 未給為本套件之預設60日; 非負整數照用(不受計時器上限約24.8日所限); 負值或超出安全整數者改用預設', function() {
        let DAY = 86400000
        for (let sync of [false, true]) {
            let g = (o) => readSaveSettings(sync ? 'syncCot' : 'saveCot', 't', '133741', o, sync).run.timeGrace
            assert.strictEqual(g({}), 60 * DAY)
            assert.strictEqual(g({ timeGrace: 400 * DAY }), 400 * DAY)
            assert.strictEqual(g({ timeGrace: Number.MAX_SAFE_INTEGER }), Number.MAX_SAFE_INTEGER)
            assert.strictEqual(g({ timeGrace: 0 }), 0)
            assert.strictEqual(g({ timeGrace: -1 }), 60 * DAY)
            assert.strictEqual(g({ timeGrace: Number.MAX_SAFE_INTEGER * 2 }), 60 * DAY)
        }
    })

})

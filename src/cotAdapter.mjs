import getDayOfWeek from 'wsemi/src/getDayOfWeek.mjs'
import { defineAdapter } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { rawToRow, pickRaw, serRaws, parseBody, folderOfCode } from './datasets.mjs'
import { buildUrl, yearsQuery, rowsQuery, classifyYears, classifyRows, classifyStatus } from './query.mjs'
import { getRelease, yearReleaseEndMs, MIN_DATE } from './release.mjs'
import { etClock } from './etClock.mjs'


//持倉報告之來源轉接(內部使用; 單一擁有者): 以w-dwdata-source之鉤子接入其單位迴圈——單位為報告日之年('YYYY'), 提交為merge(以報告日為穩定鍵合併, 舊鍵保留), 本體為該年各列之來源原值(pickRaw)之JSON陣列
//每輪先以一個請求取該市場各年之列數(listUnits): 定出應有之年(市場最早之年起; 代號不存在即失敗)、供取得時驗列數(回應少於已知之列數即不完整; 有列而各年列數無該年者無從核對; 皆不寫)
//取得(obtain): 本輪須取之相鄰年以一個查詢取得(依報告日分頁, 跨頁以識別去重); 逐列檢核不合格者, 多年之查詢改為逐年重取, 使不合格只及於所在之年
//開放(isOpen): 該年之界線(最後一份報告之估算公布時刻+timeGrace)之前, 或已存之檔取得於界線之前(界線之後確認一次)


//SOURCE, 來源代號(資料夾之一段、opt.endpoint之來源)
let SOURCE = 'cftc'

//DATASET, 鉤子之資料集名(rowsOf之dataset)
let DATASET = 'cot'

//YEARS_LIMIT, 各年列數之查詢之筆數上限(年數遠小於此)
let YEARS_LIMIT = 1000

//MIN_YEAR, 報告日之最早年份(公布日之估算以1986年以後之聯邦假日規則為準)
let MIN_YEAR = Number(MIN_DATE.slice(0, 4))


//withRelease, 列加上公布日之估算(releaseDate、releaseAt; 見release.mjs): 報告日為週六、週日(來源未見)者為null(1986年以前之年非單位鍵, 不會到此); 其他錯誤(如Node缺時區資料)不吞, 交由底層以固定訊息回報
let withRelease = (row) => {
    let w = getDayOfWeek(row.date)
    //只有週六、週日給null; 不是存在之日者(w為null)交由getRelease拋錯, 不當成週末
    let rel = w === 0 || w === 6 ? { releaseDate: null, releaseAt: null } : getRelease(row.date)
    return { ...row, releaseDate: rel.releaseDate, releaseAt: rel.releaseAt }
}


/**
 * 建立一個市場(代號或名稱)於一個資料集之鉤子(內部使用；defineAdapter之回傳)。資料夾為 <source>/<資料集之資料夾>/<代號(+換為_)>；依名稱者只供下載(不存檔，資料夾段為'byName')。
 *
 * @function makeCotAdapter
 * @param {Object} ds - 資料集之描述(DATASETS之一項)
 * @param {Object} sel - 市場之指定 { kind: 'code', code } 或 { kind: 'name', name }
 * @param {Integer} limit - 每頁筆數
 * @returns {Object} 回傳鉤子
 */
let makeCotAdapter = (ds, sel, limit) => {

    //loadYears, 各年之列數(一輪內只請求一次; 結果或失敗皆快取)
    let loadYears = async (env) => {
        let c = env.cache.get('years')
        if (c !== undefined) {
            return c
        }
        let r = await env.fetch({ method: 'GET', url: buildUrl(env.endpoint, ds, yearsQuery(sel, YEARS_LIMIT)), headers: { Accept: 'application/json' } }, classifyYears(YEARS_LIMIT))
        c = r.kind === 'ok' ? { years: r.result } : { fail: r }
        env.cache.set('years', c)
        return c
    }

    //pageRows, 取得[from, to]之各列(依報告日分頁): 回傳 { fail }(請求失敗)、{ problem, request }(逐列檢核不合格; request為判定所依之單一請求, 須比對多列者不帶)或 { recs: [{ raw, row }], fetchedAt(第一頁之請求時刻) }
    let pageRows = async (env, from, to) => {
        let recs = []
        let got = new Map()
        let cur = from
        let prev = ''
        let fetchedAt
        while (true) {
            let r = await env.fetch({ method: 'GET', url: buildUrl(env.endpoint, ds, rowsQuery(sel, cur, to, limit)), headers: { Accept: 'application/json' } }, classifyRows(limit))
            if (r.kind !== 'ok') {
                return { fail: r }
            }
            if (fetchedAt === undefined) {
                fetchedAt = r.fetchedAt
            }
            let data = r.result
            for (let x of data) {
                let raw = pickRaw(x)
                let row = rawToRow(raw)
                if (row === null) {
                    return { problem: 'invalidRow', request: r.request }
                }
                if (row.date < cur || row.date > to || row.date < prev) {
                    return { problem: 'dateOutOfRange', request: r.request }
                }
                if (sel.kind === 'code' ? row.code !== sel.code : row.market !== sel.name) {
                    return { problem: 'marketMismatch', request: r.request }
                }
                let s = JSON.stringify(raw)
                let o = got.get(row.id)
                if (o !== undefined) {
                    if (o !== s) {
                        return { problem: 'idConflict' }
                    }
                    continue //跨頁重複(下一頁自前一頁末列之報告日起)
                }
                got.set(row.id, s)
                prev = row.date
                recs.push({ raw, row })
            }
            if (data.length < limit) {
                return { recs, fetchedAt }
            }
            let last = rawToRow(pickRaw(data[data.length - 1])).date
            if (last === cur) {
                return { problem: 'overflow', request: r.request } //整頁皆同一報告日, 無法前進
            }
            cur = last
        }
    }

    //buildYear, 一年之取得結果: 無列為empty(各年列數有該年者為incomplete); 同一報告日兩列為invalid(duplicate); 有列而各年列數無該年為invalid(noCount, 缺值不當成零); 列數少於各年列數之查詢所示者為invalid(incomplete, 回應不完整不當成功); ok與empty帶該查詢之取得時刻(快取供數年, 表頭之取得時刻不晚於實際取得)
    let buildYear = (y, recs, years, fetchedAt) => {
        if (recs.length === 0) {
            if (years.has(y)) {
                return { kind: 'invalid', code: 'incomplete' }
            }
            return { kind: 'empty', result: { year: y }, fetchedAt }
        }
        for (let i = 1; i < recs.length; i++) {
            if (recs[i].row.date === recs[i - 1].row.date) {
                return { kind: 'invalid', code: 'duplicate' }
            }
        }
        if (!years.has(y)) {
            return { kind: 'invalid', code: 'noCount' }
        }
        if (recs.length < years.get(y)) {
            return { kind: 'invalid', code: 'incomplete' }
        }
        return { kind: 'ok', body: serRaws(recs.map((v) => v.raw)), fetchedAt }
    }

    //fetchRun, 以一個查詢(可分頁)取得相鄰之數年, 結果存入env.cache('y:<年>'); 逐列檢核不合格時, 多年者改為逐年重取
    let fetchRun = async (env, run, years) => {
        let res = await pageRows(env, `${run[0]}-01-01`, `${run[run.length - 1]}-12-31`)
        if (res.fail) {
            for (let y of run) {
                env.cache.set(`y:${y}`, res.fail)
            }
            return
        }
        if (res.problem) {
            if (run.length > 1) {
                for (let y of run) {
                    await fetchRun(env, [y], years)
                }
                return
            }
            env.cache.set(`y:${run[0]}`, { kind: 'invalid', code: res.problem, request: res.request })
            return
        }
        for (let y of run) {
            env.cache.set(`y:${y}`, buildYear(y, res.recs.filter((v) => v.row.date.slice(0, 4) === y), years, res.fetchedAt))
        }
    }

    let isYear = (k) => typeof k === 'string' && /^\d{4}$/.test(k) && Number(k) >= MIN_YEAR

    //isOpenYear, 年之開放(鉤子isOpen): 現在尚未過界線(該年最後一份報告之估算公布時刻+timeGrace); 或已存之檔(資料或記號)取得於界線之前——界線內存過而其後未再執行者, 界線之後仍重取一次(內容不變只更新表頭), 不致永缺其後公布之週。取得時刻無法解析者寧重取
    let isOpenYear = (unit, env, stored) => {
        let end = yearReleaseEndMs(Number(unit.key)) + env.timeGrace
        if (env.now < end) {
            return true
        }
        let at = stored ? stored.fetchedAt : null //合格之已存檔之取得時刻(ISO字串), 其他為null
        return typeof at === 'string' && !(Date.parse(at) >= end)
    }

    return defineAdapter({
        source: SOURCE,
        dir: [ds.folder, sel.kind === 'code' ? folderOfCode(sel.code) : 'byName'],
        datasets: [DATASET],
        clock: etClock,
        fmt: 'json-rows',
        commit: 'merge',
        keysOf: (p) => p.rows.map((r) => r.date),
        mergeBodies: (oldP, newP) => {
            let m = new Map()
            for (let i = 0; i < oldP.rows.length; i++) {
                m.set(oldP.rows[i].date, pickRaw(oldP.raws[i]))
            }
            let changed = []
            for (let i = 0; i < newP.rows.length; i++) {
                let d = newP.rows[i].date
                let nv = pickRaw(newP.raws[i])
                let ov = m.get(d)
                if (ov !== undefined && JSON.stringify(ov) !== JSON.stringify(nv)) {
                    changed.push(d)
                }
                m.set(d, nv)
            }
            let ds0 = [...m.keys()].sort()
            return { body: serRaws(ds0.map((d) => m.get(d))), changed }
        },
        listUnits: async (env) => {
            let c = await loadYears(env)
            if (c.fail) {
                return { units: [], failed: [{ unit: null, kind: c.fail.kind, httpStatus: c.fail.httpStatus, attempts: c.fail.attempts, request: c.fail.request }], pending: 0 }
            }
            let ys = [...c.years.keys()].sort()
            if (ys.length === 0) {
                return { units: [], failed: [{ unit: null, kind: 'marketNotFound', httpStatus: null, attempts: 0 }], pending: 0 } //代號(或名稱)於此資料集無任何列: 不當成「已是最新」
            }
            let first = Math.max(Number(ys[0]), MIN_YEAR)
            let thisYear = Number(env.today.slice(0, 4))
            let fy = env.from === null ? first : Math.max(first, Number(env.from.slice(0, 4)))
            let ty = env.to === null ? thisYear : Math.min(thisYear, Number(env.to.slice(0, 4)))
            let units = []
            for (let y = fy; y <= ty; y++) {
                units.push({ key: String(y) })
            }
            return { units, failed: [], pending: 0 }
        },
        unitKeyOfDay: (day) => day.slice(0, 4),
        isUnitKey: isYear,
        isOpen: isOpenYear,
        obtain: async (unit, env) => {
            let k = `y:${unit.key}`
            if (!env.cache.has(k)) {
                let c = await loadYears(env)
                if (c.fail) {
                    return c.fail
                }
                let run = [unit.key]
                while (env.needed.includes(String(Number(run[run.length - 1]) + 1))) {
                    run.push(String(Number(run[run.length - 1]) + 1))
                }
                await fetchRun(env, run, c.years)
            }
            return env.cache.get(k)
        },
        classifyEmpty: (unit, er, now) => (Number(unit.key) >= Number(etClock.dayOf(now).slice(0, 4)) ? 'transient' : 'unconfirmed'),
        checkStored: (body, head, unit) => {
            if (head.state !== 'data') {
                return { ok: body.length === 0, parsed: null }
            }
            let p = parseBody(body, unit.key, sel)
            return { ok: p !== null, parsed: p }
        },
        isMissing: () => false,
        rowsOf: (p, dataset, range) => p.rows.filter((r) => (range.from === null || r.date >= range.from) && (range.to === null || r.date <= range.to)).map(withRelease),
        classifyStatus,
    })
}


export { SOURCE, DATASET, withRelease, makeCotAdapter }
export default makeCotAdapter

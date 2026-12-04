import assert from 'assert'
import { spawnSync } from 'child_process'
import { getRelease, holidaysOfYear, isHoliday, releaseDateOf, lastReportDateOf, yearReleaseEndMs } from '../src/release.mjs'
import { etClock } from '../src/etClock.mjs'
import { fxJson } from './tools/socrata.mjs'


//規格: sgud/rule/rulebook.md 之 CF-REL(公布日之估算)與 CF-CLK(美東時鐘)
//依據: CFTC公布日程(https://www.cftc.gov/MarketReports/CommitmentsofTraders/ReleaseSchedule/index.htm, 2026-12-03讀取: 'The Commitments of Traders reports are released at 3:30 p.m. Eastern time ... usually released on Friday ... Federal holidays may delay release by one or two days')之2026年各公布日('*'為聯邦假日所致之延後), 及其所對應之報告日(各公布日之前一個週二)


//SCHEDULE_2026, [報告日, 公布日]
let SCHEDULE_2026 = [
    ['2025-12-30', '2026-01-05'], ['2026-01-06', '2026-01-09'], ['2026-01-13', '2026-01-16'], ['2026-01-20', '2026-01-23'], ['2026-01-27', '2026-01-30'],
    ['2026-02-03', '2026-02-06'], ['2026-02-10', '2026-02-13'], ['2026-02-17', '2026-02-20'], ['2026-02-24', '2026-02-27'],
    ['2026-03-03', '2026-03-06'], ['2026-03-10', '2026-03-13'], ['2026-03-17', '2026-03-20'], ['2026-03-24', '2026-03-27'],
    ['2026-03-31', '2026-04-03'], ['2026-04-07', '2026-04-10'], ['2026-04-14', '2026-04-17'], ['2026-04-21', '2026-04-24'],
    ['2026-04-28', '2026-05-01'], ['2026-05-05', '2026-05-08'], ['2026-05-12', '2026-05-15'], ['2026-05-19', '2026-05-22'], ['2026-05-26', '2026-05-29'],
    ['2026-06-02', '2026-06-05'], ['2026-06-09', '2026-06-12'], ['2026-06-16', '2026-06-22'], ['2026-06-23', '2026-06-26'],
    ['2026-06-30', '2026-07-06'], ['2026-07-07', '2026-07-10'], ['2026-07-14', '2026-07-17'], ['2026-07-21', '2026-07-24'], ['2026-07-28', '2026-07-31'],
    ['2026-08-04', '2026-08-07'], ['2026-08-11', '2026-08-14'], ['2026-08-18', '2026-08-21'], ['2026-08-25', '2026-08-28'],
    ['2026-09-01', '2026-09-04'], ['2026-09-08', '2026-09-11'], ['2026-09-15', '2026-09-18'], ['2026-09-22', '2026-09-25'],
    ['2026-09-29', '2026-10-02'], ['2026-10-06', '2026-10-09'], ['2026-10-13', '2026-10-16'], ['2026-10-20', '2026-10-23'], ['2026-10-27', '2026-10-30'],
    ['2026-11-03', '2026-11-06'], ['2026-11-10', '2026-11-16'], ['2026-11-17', '2026-11-20'], ['2026-11-24', '2026-11-30'],
    ['2026-12-01', '2026-12-04'], ['2026-12-08', '2026-12-11'], ['2026-12-15', '2026-12-18'], ['2026-12-22', '2026-12-28'],
]


//獨立參考解(依CF-REL之規則; 以逐日推進之Date實作, 不用受測之src與wsemi之日期函數)
//utcDate, 年月日之UTC日期(setUTCFullYear: 年份0~99不對映為19xx)
let utcDate = (y, m, d) => {
    let t = new Date(0)
    t.setUTCFullYear(y, m - 1, d)
    return t
}
let ymd = (t) => t.toISOString().slice(0, 10)
let plus = (s, n) => {
    let t = new Date(`${s}T00:00:00Z`)
    t.setUTCDate(t.getUTCDate() + n)
    return ymd(t)
}
let dowOf = (s) => new Date(`${s}T00:00:00Z`).getUTCDay()

//refMonth, 某月之各日('YYYY-MM-DD')
let refMonth = (y, m) => {
    let out = []
    for (let d = 1; d <= 31; d++) {
        let t = utcDate(y, m, d)
        if (t.getUTCMonth() === m - 1) {
            out.push(ymd(t))
        }
    }
    return out
}

let refCache = new Map()
let refHolidays = (y) => {
    if (refCache.has(y)) {
        return refCache.get(y)
    }
    let nth = (m, dow, n) => refMonth(y, m).filter((s) => dowOf(s) === dow)[n - 1]
    let obs = (yy, m, d) => {
        let s = ymd(utcDate(yy, m, d))
        return dowOf(s) === 6 ? plus(s, -1) : dowOf(s) === 0 ? plus(s, 1) : s
    }
    let all = [obs(y, 1, 1), obs(y + 1, 1, 1), nth(1, 1, 3), nth(2, 1, 3), refMonth(y, 5).filter((s) => dowOf(s) === 1).at(-1), obs(y, 7, 4), nth(9, 1, 1), nth(10, 1, 2), obs(y, 11, 11), nth(11, 4, 4), obs(y, 12, 25)]
    if (y >= 2021) {
        all.push(obs(y, 6, 19))
    }
    let s = new Set(all.filter((v) => v.slice(0, 4) === String(y).padStart(4, '0')))
    refCache.set(y, s)
    return s
}

let refIsHoliday = (s) => refHolidays(Number(s.slice(0, 4))).has(s)

//refLastReport, 該年最後一個週二, 遇假日為其前一日
let refLastReport = (y) => {
    let d = refMonth(y, 12).filter((s) => dowOf(s) === 2).at(-1)
    return refIsHoliday(d) ? plus(d, -1) : d
}

//refRelease, 當週週五, 週三至週五每一假日順延一個營業日
let refRelease = (date) => {
    let friday = plus(date, 5 - dowOf(date))
    let n = [plus(friday, -2), plus(friday, -1), friday].filter(refIsHoliday).length
    let r = friday
    while (n > 0) {
        r = plus(r, 1)
        if (dowOf(r) >= 1 && dowOf(r) <= 5 && !refIsHoliday(r)) {
            n--
        }
    }
    return r
}


//SRC_RELEASE、SRC_CLOCK, 子行程匯入之受測模組
let SRC_RELEASE = new URL('../src/release.mjs', import.meta.url).href
let SRC_CLOCK = new URL('../src/etClock.mjs', import.meta.url).href

//runChild, 於子行程執行ESM程式碼(輸出一行JSON); env為追加之環境變數
let runChild = (code, env = {}) => {
    let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10000, windowsHide: true, env: { ...process.env, ...env } })
    assert.ok(!r.error, `子行程未於時限內結束: ${r.error && r.error.code}`)
    assert.strictEqual(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
}

//runIsolated, 於子行程呼叫release.mjs之函數(懸置之回歸以子行程逾時呈現; 同步之無限迴圈在mocha行程內無法以逾時中止)
let runIsolated = (calls) => runChild(`import * as m from ${JSON.stringify(SRC_RELEASE)}; let out = ${JSON.stringify(calls)}.map(([f, a]) => { try { return { v: m[f](a) } } catch (e) { return { err: e.message } } }); console.log(JSON.stringify(out))`)


describe('unit-release', function() {

    it('L1 CFTC公布日程(2026年)之52個公布日: 依報告日估得者全數相符', function() {
        assert.strictEqual(SCHEDULE_2026.length, 52)
        let bad = SCHEDULE_2026.filter(([d, r]) => releaseDateOf(d) !== r).map(([d, r]) => `${d}: ${releaseDateOf(d)} != ${r}`)
        assert.deepStrictEqual(bad, [])
    })

    it('L2 美國聯邦假日(2026年)之放假日: 元旦、馬丁路德金日、總統日、國殤日、六月節、獨立紀念日(7月4日為週六, 移至7月3日)、勞動節、哥倫布日、退伍軍人節、感恩節、聖誕節', function() {
        assert.deepStrictEqual([...holidaysOfYear(2026)].sort(), ['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25'])
    })

    it('L3 假日之移補: 週日移至週一; 元旦遇週六移至前一年12月31日(併入前一年); 六月節2021年起', function() {
        assert.ok(isHoliday('2023-01-02')) //2023-01-01為週日
        assert.ok(!isHoliday('2023-01-01'))
        assert.ok(!isHoliday('2022-12-31')) //2023-01-01為週日(移至週一), 故2022-12-31(週六)非假日
        assert.ok(isHoliday('2021-12-31')) //2022-01-01為週六, 放假日為2021-12-31
        assert.ok(!isHoliday('2022-01-01'))
        assert.ok(isHoliday('2021-06-18')) //2021-06-19為週六, 移至週五; 2021為六月節之第一年
        assert.ok(!isHoliday('2020-06-19'))
        assert.ok(isHoliday('2022-12-26')) //聖誕節週日移至週一
    })

    it('L4 公布日之規則: 該週週三至週五之假日各順延一個營業日(週四、週五、週三之假日皆然); 週一與週二之假日不順延', function() {
        assert.strictEqual(releaseDateOf('2026-03-03'), '2026-03-06') //無假日
        assert.strictEqual(releaseDateOf('2026-11-24'), '2026-11-30') //週四感恩節
        assert.strictEqual(releaseDateOf('2026-12-22'), '2026-12-28') //週五聖誕節
        assert.strictEqual(releaseDateOf('2026-11-10'), '2026-11-16') //週三退伍軍人節
        assert.strictEqual(releaseDateOf('2026-01-20'), '2026-01-23') //報告日之前一日(週一)為馬丁路德金日: 不順延
        assert.strictEqual(releaseDateOf('2023-07-03'), '2023-07-07') //報告日為週一(週二為獨立紀念日): 週二之假日不順延; 實測該列之createdAt為2023-07-07T19:30:04Z
        assert.strictEqual(releaseDateOf('2018-12-24'), '2018-12-28') //同上(週二為聖誕節)
        assert.strictEqual(releaseDateOf('2025-11-10'), '2025-11-14') //同上(週二為退伍軍人節; 該週實際因政府停擺而晚補發, 非本規則所能估)
    })

    it('L5 報告日為週一或週三者亦可估算(來源有少數週一與週三之報告日)', function() {
        assert.strictEqual(releaseDateOf('2026-03-02'), '2026-03-06')
        assert.strictEqual(releaseDateOf('2026-03-04'), '2026-03-06')
    })

    it('L6 公布時刻: 美東時間15:30以UTC之ISO字串表示(冬令20:30Z, 夏令19:30Z); 日光節約轉換日之前後亦正確', function() {
        assert.deepStrictEqual(getRelease('2026-11-24'), { releaseDate: '2026-11-30', releaseAt: '2026-11-30T20:30:00.000Z' })
        assert.deepStrictEqual(getRelease('2026-07-14'), { releaseDate: '2026-07-17', releaseAt: '2026-07-17T19:30:00.000Z' })
        assert.strictEqual(getRelease('2026-03-03').releaseAt, '2026-03-06T20:30:00.000Z') //夏令自2026-03-08
        assert.strictEqual(getRelease('2026-03-10').releaseAt, '2026-03-13T19:30:00.000Z')
        assert.strictEqual(getRelease('2026-10-27').releaseAt, '2026-10-30T19:30:00.000Z') //冬令自2026-11-01
        assert.strictEqual(getRelease('2026-11-03').releaseAt, '2026-11-06T20:30:00.000Z')
    })

    it('L7 輸入不合格: 非曆日字串、1900年以前、1986年以前、週六與週日皆拋錯, 訊息不帶輸入值', function() {
        let bads = [undefined, null, 5, '2026-13-01', '2026-02-30', '26-01-01', '2026/01/01', '0099-01-05', '1985-12-31']
        for (let b of bads) {
            assert.throws(() => getRelease(b), /^Error: invalid date: must be/, String(b))
        }
        assert.throws(() => getRelease('2026-11-28'), /must be a weekday/) //週六
        assert.throws(() => getRelease('2026-11-29'), /must be a weekday/) //週日
        for (let b of ['2026-02-30', '1985-12-31']) {
            try {
                getRelease(b)
            }
            catch (err) {
                assert.ok(!err.message.includes(b))
            }
        }
    })

    it('L8 與實際上傳時刻(列級系統欄位:created_at)之全面核對: 2022-09-13至2026-11-24之220週(夾具, 取自芝商所比特幣期貨; 以太幣為同一批次)中, 199週之估算公布時刻後0~3小時內即上傳; 其餘21週為非預期之延後(2023-01~03、2025-01-07、2025-09-30~12-23), 估算無法涵蓋', function() {
        let fixture = fxJson('created_133741_20220913_20261124.json')
        assert.strictEqual(fixture.bulkLoadAt, '2022-09-13T14:16:09.004Z') //此前之列為整批載入(createdAt皆同一時刻), 不是公布時刻, 不在夾具內
        assert.strictEqual(fixture.rows.length, 220)
        let late = []
        let normal = 0
        for (let { date, createdAt } of fixture.rows) {
            let d = Date.parse(createdAt) - Date.parse(getRelease(date).releaseAt)
            if (d >= 0 && d <= 3 * 3600 * 1000) {
                normal++
            }
            else {
                assert.ok(d > 3 * 3600 * 1000, `${date}: 估算之公布時刻晚於實際上傳(${d} 毫秒)`)
                late.push(date)
            }
        }
        assert.strictEqual(normal, 199)
        //21週之成因皆見於CFTC之Historical Special Announcements(2026-12-03讀取): 2023-01-31~03-14為ION資安事件致延後補發('The cyber-related incident at ION prevented the submission of timely and accurate data'); 2025-01-07為國喪休館('This week's Commitments of Traders Report will be released on Monday, January 13, 2025'); 2025-09-30~12-23為政府停擺('interrupted from October 1 – November 12 due to a lapse in federal appropriations')後依序補發
        assert.deepStrictEqual(late, ['2023-01-31', '2023-02-07', '2023-02-14', '2023-02-21', '2023-02-28', '2023-03-07', '2023-03-14', '2025-01-07', '2025-09-30', '2025-10-07', '2025-10-14', '2025-10-21', '2025-10-28', '2025-11-04', '2025-11-10', '2025-11-18', '2025-11-25', '2025-12-02', '2025-12-09', '2025-12-16', '2025-12-23'])
        //2025-01-07之實際上傳日即公告之2025-01-13(週一)
        let r = fixture.rows.find((x) => x.date === '2025-01-07')
        assert.strictEqual(r.createdAt.slice(0, 10), '2025-01-13')
    })

    it('L9 與實際公布時刻(來源之列級系統欄位:created_at)比對: 2026年之夾具4列, 3列在公布時刻之後2分鐘內(來源於15:30:05上傳), 1列延後(實測2026-07-14晚約1.4小時)', function() {
        //實測值: 報告日 -> :created_at(取自夾具raw_133741_20260701_0731.json)
        let created = { '2026-07-07': '2026-07-10T19:31:01.434Z', '2026-07-14': '2026-07-17T20:54:53.634Z', '2026-07-21': '2026-07-24T19:30:05.905Z', '2026-07-28': '2026-07-31T19:30:06.817Z' }
        for (let [d, c] of Object.entries(created)) {
            let diff = Date.parse(c) - Date.parse(getRelease(d).releaseAt)
            if (d === '2026-07-14') {
                assert.ok(diff > 3600 * 1000 && diff < 2 * 3600 * 1000, `${d} ${diff}`)
            }
            else {
                assert.ok(diff >= 0 && diff < 120 * 1000, `${d} ${diff}`)
            }
        }
    })

    it('L10 某年最後一份報告: 最後一個週二, 遇聯邦假日改為其前一日(2018-12-25聖誕節 → 2018-12-24); 其估算公布時刻(開放中之年之判斷用)', function() {
        assert.strictEqual(lastReportDateOf(2026), '2026-12-29')
        assert.strictEqual(lastReportDateOf(2024), '2024-12-31') //實查2024之末列為2024-12-31(53列)
        assert.strictEqual(lastReportDateOf(2025), '2025-12-30')
        assert.strictEqual(lastReportDateOf(2018), '2018-12-24')
        assert.strictEqual(new Date(yearReleaseEndMs(2025)).toISOString(), '2026-01-05T20:30:00.000Z') //公布日程: 01月05日*(元旦為週四, 週五順延至週一)
        assert.strictEqual(new Date(yearReleaseEndMs(2024)).toISOString(), '2025-01-06T20:30:00.000Z') //2025-01-01為週三: 週五順延至週一
    })

    it('L11 美東時鐘(鉤子之clock): dayOf依America/New_York(含日光節約), midnightOf為該日00:00之時刻(轉換日之前後正確); 無效日期為NaN', function() {
        assert.strictEqual(etClock.dayOf(Date.parse('2026-03-08T04:59:59Z')), '2026-03-07')
        assert.strictEqual(etClock.dayOf(Date.parse('2026-03-08T05:00:00Z')), '2026-03-08')
        assert.strictEqual(etClock.dayOf(Date.parse('2026-07-01T03:59:59Z')), '2026-06-30')
        assert.strictEqual(etClock.dayOf(Date.parse('2026-07-01T04:00:00Z')), '2026-07-01')
        assert.strictEqual(new Date(etClock.midnightOf('2026-03-08')).toISOString(), '2026-03-08T05:00:00.000Z') //轉換日之00:00仍為冬令
        assert.strictEqual(new Date(etClock.midnightOf('2026-03-09')).toISOString(), '2026-03-09T04:00:00.000Z')
        assert.strictEqual(new Date(etClock.midnightOf('2026-11-01')).toISOString(), '2026-11-01T04:00:00.000Z') //轉換日之00:00仍為夏令
        assert.strictEqual(new Date(etClock.midnightOf('2026-11-02')).toISOString(), '2026-11-02T05:00:00.000Z')
        assert.ok(Number.isNaN(etClock.midnightOf('2026-02-30')))
        assert.ok(Number.isNaN(etClock.midnightOf(null)))
        assert.ok(Number.isNaN(etClock.midnightOf(['2026-03-08']))) //非字串者(不因字串化而成日期)
        assert.ok(Number.isNaN(etClock.midnightOf('2026-03-08T00:00:00'))) //只收日期
        assert.strictEqual(new Date(etClock.midnightOf('2026-01-15')).toISOString(), '2026-01-15T05:00:00.000Z') //冬令UTC-5
        assert.strictEqual(new Date(etClock.midnightOf('2026-07-15')).toISOString(), '2026-07-15T04:00:00.000Z') //夏令UTC-4
        //midnightOf與dayOf互逆(每日; 跨兩次日光節約轉換)
        for (let t = Date.parse('2026-01-01T12:00:00Z'); t < Date.parse('2027-01-01T00:00:00Z'); t += 86400000) {
            let d = new Date(t).toISOString().slice(0, 10)
            let m = etClock.midnightOf(d)
            assert.strictEqual(etClock.dayOf(m), d, d)
            assert.strictEqual(etClock.dayOf(m - 1) < d, true, d)
        }
    })

    it('L12 聯邦假日、某年最後一份報告與公布日之估算, 與依規則逐日推算之參考解逐一相符(0~99、1986~2100與9990~9998年; 含閏年、跨月、跨年之移補; 年份0~99不對映為19xx)', function() {
        let years = []
        for (let y = 0; y <= 99; y++) {
            years.push(y)
        }
        for (let y = 1986; y <= 2100; y++) {
            years.push(y)
        }
        for (let y = 9990; y <= 9998; y++) {
            years.push(y)
        }
        let badHolidays = years.filter((y) => JSON.stringify([...holidaysOfYear(y)].sort()) !== JSON.stringify([...refHolidays(y)].sort()))
        assert.deepStrictEqual(badHolidays, [])
        let badLast = years.filter((y) => lastReportDateOf(y) !== refLastReport(y)).map((y) => `${y}: ${lastReportDateOf(y)} != ${refLastReport(y)}`)
        assert.deepStrictEqual(badLast, [])
        let n = 0
        let bad = []
        let crossYear = 0
        for (let d = '1986-01-01'; d <= '2100-12-31'; d = plus(d, 1)) {
            if (dowOf(d) === 0 || dowOf(d) === 6) {
                continue
            }
            n++
            let want = refRelease(d)
            if (want.slice(0, 4) !== d.slice(0, 4)) {
                crossYear++
            }
            if (releaseDateOf(d) !== want) {
                bad.push(`${d}: ${releaseDateOf(d)} != ${want}`)
            }
        }
        assert.deepStrictEqual(bad.slice(0, 5), [])
        //資料之鑑別前提: 走訪夠多之日, 且含公布日跨至次年者
        assert.ok(n > 29000 && crossYear > 100, `${n} ${crossYear}`)
        //年份1~99之公布日(內部函數之域; 公開之getRelease以1986年為下限): 星期不得以19xx年推算
        let badLow = []
        for (let d = '0001-01-01'; d <= '0099-12-31'; d = plus(d, 1)) {
            if (dowOf(d) === 0 || dowOf(d) === 6) {
                continue
            }
            if (releaseDateOf(d) !== refRelease(d)) {
                badLow.push(`${d}: ${releaseDateOf(d)} != ${refRelease(d)}`)
            }
        }
        assert.deepStrictEqual(badLow.slice(0, 5), [])
    })

    it('L13 跨年與跨月之邊界: 週五為元旦之移補(併入前一年)者公布日順延至次年; 閏年二月之報告公布於三月', function() {
        assert.strictEqual(releaseDateOf('2021-12-28'), '2022-01-03') //2021-12-31為2022年元旦之放假日(週五)
        assert.strictEqual(releaseDateOf('2024-02-27'), '2024-03-01') //閏年: 2024-02-29為週四
        assert.strictEqual(releaseDateOf('2023-02-28'), '2023-03-03')
        assert.strictEqual(releaseDateOf('2028-02-29'), '2028-03-03')
        assert.strictEqual(lastReportDateOf(2029), '2029-12-24') //2029-12-25為週二(聖誕節): 改為前一日
        assert.strictEqual(getRelease('2021-12-28').releaseAt, '2022-01-03T20:30:00.000Z')
    })

    it('L14 公布日超出西曆9999年者(9999-12-27起之週: 10000年元旦之放假日9999-12-31使公布順延至10000-01-03): getRelease拋錯、releaseDateOf回\'\', 皆不懸置; 前一週照常', function() {
        let out = runIsolated([
            ['getRelease', '9999-12-27'],
            ['getRelease', '9999-12-31'],
            ['releaseDateOf', '9999-12-28'],
            ['releaseDateOf', '9999-12-26'],
            ['yearReleaseEndMs', 9999],
            ['getRelease', '9999-12-26'],
            ['getRelease', '9999-12-24'],
            ['releaseDateOf', '9999-12-25'],
            ['lastReportDateOf', 9999],
        ])
        let msg = 'invalid date: must be 9999-12-24 or earlier'
        assert.deepStrictEqual(out.slice(0, 5), [{ err: msg }, { err: msg }, { v: '' }, { v: '' }, { err: msg }])
        assert.deepStrictEqual(out[5], { err: 'invalid date: must be a weekday (Monday to Friday)' }) //週日仍依週末拒收
        assert.deepStrictEqual(out[6].v, { releaseDate: '9999-12-27', releaseAt: '9999-12-27T20:30:00.000Z' }) //9999-12-24(聖誕節之放假日)為週五: 順延至週一
        assert.strictEqual(out[7].v, '9999-12-27') //週六之所在週亦同
        assert.strictEqual(out[8].v, '9999-12-28')
    })

    it('L15 內部函數遇不存在或非標準寫法之日期字串、超出0000~9999之年者回傳\'\'(同wsemi之日期函數; 公開之getRelease先行檢查而拋錯, 不受影響)', function() {
        let out = runIsolated([
            ['releaseDateOf', '2026-02-30'],
            ['releaseDateOf', '2026-13-01'],
            ['releaseDateOf', 'abc'],
            ['releaseDateOf', ''],
            ['releaseDateOf', '+010000-01-01'],
            ['lastReportDateOf', 10000],
            ['releaseDateOf', null],
            ['releaseDateOf', 5],
            ['releaseDateOf', {}],
            ['releaseDateOf', '0000-01-01'], //週六: 該週週五在0000年之前; 假日集合不得含''(否則順延迴圈永不終止)
            ['releaseDateOf', '0000-01-02'], //週日: 該週週五0000-01-07
        ])
        assert.deepStrictEqual(out, [{ v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '0000-01-07' }])
    })

    it('L16 報告日之下限: 1900年以前視為不合格之值(含0000~0099年), 1900~1985年者為早於1986-01-01', function() {
        for (let b of ['0000-01-04', '0050-03-08', '0099-12-31', '1899-12-29']) {
            assert.throws(() => getRelease(b), /^Error: invalid date: must be a date string YYYY-MM-DD$/, b)
        }
        for (let b of ['1900-01-02', '1985-12-31']) {
            assert.throws(() => getRelease(b), /^Error: invalid date: must be 1986-01-01 or later$/, b)
        }
        assert.strictEqual(getRelease('1986-01-01').releaseDate, '1986-01-06') //下限當日(含); 當週之元旦(週三)使公布順延至週一
        assert.strictEqual(getRelease('1986-01-07').releaseDate, '1986-01-10')
    })

    it('L17 美東時鐘之界外與地方平時: 年份0000~0099不對映為19xx; 1883-11-18以前依紐約之地方平時(UTC-4:56:02); ms不是時刻者拋固定訊息', function() {
        assert.strictEqual(etClock.dayOf(Date.parse('0000-06-01T12:00:00Z')), '0000-06-01')
        assert.strictEqual(etClock.dayOf(Date.parse('0050-06-01T12:00:00Z')), '0050-06-01')
        assert.strictEqual(new Date(etClock.midnightOf('1800-01-01')).toISOString(), '1800-01-01T04:56:02.000Z')
        assert.strictEqual(etClock.dayOf(Date.parse('1800-01-01T04:56:01Z')), '1799-12-31')
        assert.strictEqual(etClock.dayOf(Date.parse('1800-01-01T04:56:02Z')), '1800-01-01')
        //只收數字: 數字字串(wsemi視為毫秒)、日期字串、Date物件皆不收
        for (let b of [NaN, Infinity, 8.64e15 + 1, undefined, null, '2026-03-08T05:00:00Z', '2026', '0', new Date(0)]) {
            assert.throws(() => etClock.dayOf(b), /^Error: can not get the date of America\/New_York$/, String(b))
        }
    })

    it('L18 執行環境缺美東之時區資料(Intl拒收America/New_York)者拋固定訊息, 不回傳錯誤之時刻或日期', function() {
        //子行程內令Intl.DateTimeFormat對America/New_York拋錯(須在匯入受測模組之前; wsemi依時區名快取格式器)
        let out = runChild(`
            let Orig = Intl.DateTimeFormat
            Intl.DateTimeFormat = function(locale, opt) { if (opt && opt.timeZone === 'America/New_York') { throw new RangeError('stub') } return new Orig(locale, opt) }
            let r = await import(${JSON.stringify(SRC_RELEASE)})
            let { etClock } = await import(${JSON.stringify(SRC_CLOCK)})
            let call = (f) => { try { return { v: f() } } catch (e) { return { err: e.message } } }
            console.log(JSON.stringify([
                call(() => r.getRelease('2026-11-24')),
                call(() => r.yearReleaseEndMs(2026)),
                call(() => etClock.midnightOf('2026-03-08')),
                call(() => etClock.dayOf(0)),
                call(() => Number.isNaN(etClock.midnightOf('2026-02-30'))),
            ]))
        `)
        let off = { err: 'can not get the offset of America/New_York' }
        assert.deepStrictEqual(out, [off, off, off, { err: 'can not get the date of America/New_York' }, { v: true }]) //無效之日期仍為NaN
    })

    it('L19 結果不依執行環境之時區(子行程之env.TZ): 公布日與公布時刻、假日、某年最後一份報告、美東之日期與00:00', function() {
        this.timeout(120000)
        //[時區, 該時區2026-01-15之getTimezoneOffset(分), 用以斷言TZ已生效]
        //Pacific/Apia: 2011-12-30整日不存在於該時區, 經本機時間計星期者於此失準
        let zones = [['UTC', 0], ['Asia/Taipei', -480], ['America/Los_Angeles', 480], ['Pacific/Kiritimati', -840], ['Pacific/Pago_Pago', 660], ['Asia/Kathmandu', -345], ['Australia/Lord_Howe', -660], ['America/Santiago', 180], ['Pacific/Apia', -780]]
        let code = `
            let r = await import(${JSON.stringify(SRC_RELEASE)})
            let { etClock } = await import(${JSON.stringify(SRC_CLOCK)})
            let off = new Date(Date.UTC(2026, 0, 15, 12)).getTimezoneOffset()
            let reports = ['2026-01-06', '2026-03-03', '2026-03-10', '2026-06-16', '2026-07-14', '2026-10-27', '2026-11-03', '2026-11-24', '2025-12-30', '2021-12-28']
            console.log(JSON.stringify({
                off,
                release: reports.map((d) => r.getRelease(d)),
                holidays: [2021, 2022, 2026].map((y) => [...r.holidaysOfYear(y)].sort()),
                skipped: ['2011-12-29', '2011-12-30'].map((d) => r.releaseDateOf(d)),
                last: [2018, 2025, 2026].map((y) => r.lastReportDateOf(y)),
                yearEnd: [2024, 2025].map((y) => r.yearReleaseEndMs(y)),
                day: ['2026-03-08T04:59:59Z', '2026-03-08T05:00:00Z', '2026-07-01T03:59:59Z', '2026-07-01T04:00:00Z', '2026-12-31T23:59:59Z'].map((s) => etClock.dayOf(Date.parse(s))),
                midnight: ['2026-03-08', '2026-03-09', '2026-11-01', '2026-11-02'].map((d) => etClock.midnightOf(d)),
            }))
        `
        let results = zones.map(([tz, off]) => {
            let out = runChild(code, { TZ: tz })
            assert.strictEqual(out.off, off, `TZ未生效: ${tz}`)
            delete out.off
            return [tz, out]
        })
        let base = results[0][1]
        //UTC子行程之值依規格(同L6、L10、L11)
        assert.deepStrictEqual(base.release[1], { releaseDate: '2026-03-06', releaseAt: '2026-03-06T20:30:00.000Z' })
        assert.deepStrictEqual(base.release[2], { releaseDate: '2026-03-13', releaseAt: '2026-03-13T19:30:00.000Z' })
        assert.deepStrictEqual(base.skipped, ['2011-12-30', '2011-12-30'])
        assert.deepStrictEqual(base.last, ['2018-12-24', '2025-12-30', '2026-12-29'])
        assert.strictEqual(new Date(base.yearEnd[1]).toISOString(), '2026-01-05T20:30:00.000Z')
        assert.deepStrictEqual(base.day, ['2026-03-07', '2026-03-08', '2026-06-30', '2026-07-01', '2026-12-31'])
        assert.deepStrictEqual(base.midnight.map((m) => new Date(m).toISOString()), ['2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z'])
        for (let [tz, out] of results) {
            assert.deepStrictEqual(out, base, tz)
        }
    })

})

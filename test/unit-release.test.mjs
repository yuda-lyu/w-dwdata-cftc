import assert from 'assert'
import { getRelease, holidaysOfYear, isHoliday, releaseDateOf, lastReportDateOf, yearReleaseEndMs } from '../src/release.mjs'
import { etClock, etOffsetAt } from '../src/etClock.mjs'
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
        assert.strictEqual(etOffsetAt(Date.parse('2026-01-15T12:00:00Z')), -300)
        assert.strictEqual(etOffsetAt(Date.parse('2026-07-15T12:00:00Z')), -240)
        //midnightOf與dayOf互逆(每日; 跨兩次日光節約轉換)
        for (let t = Date.parse('2026-01-01T12:00:00Z'); t < Date.parse('2027-01-01T00:00:00Z'); t += 86400000) {
            let d = new Date(t).toISOString().slice(0, 10)
            let m = etClock.midnightOf(d)
            assert.strictEqual(etClock.dayOf(m), d, d)
            assert.strictEqual(etClock.dayOf(m - 1) < d, true, d)
        }
    })

})

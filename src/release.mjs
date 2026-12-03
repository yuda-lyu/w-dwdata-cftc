import addDay from 'wsemi/src/addDay.mjs'
import getMonthLastDay from 'wsemi/src/getMonthLastDay.mjs'
import { isDate, toMs, fromMs, weekday, yearOf } from './dates.mjs'
import { etOffsetAt } from './etClock.mjs'


//公布日之估算(內部使用; 單一擁有者): 持倉報告(Commitments of Traders)之報告日(部位之日, 通常為週二; 遇週二為聯邦假日則為週一, 實測亦有少數週三)與公布日之關係
//CFTC之公布日程(https://www.cftc.gov/MarketReports/CommitmentsofTraders/ReleaseSchedule/index.htm, 2026-12-02讀取): 報告於美東時間15:30公布, 通常為報告日當週之週五; 聯邦假日可使公布延後一或二日(2026年之52個公布日以本規則推得者全數相符, 見test/unit-release.test.mjs)
//本規則為估算: 不含非預期之休館、停擺與資料延誤(CFTC之Historical Special Announcements所載: 2023年2~3月ION資安事件致報告延後補發、2025-01-09國喪休館致2025-01-07之報告延至01-13、2025-10-01~11-12政府停擺致其後之報告依序補發; 2026-12-03讀取), 實際公布時刻見各列之createdAt(README)


//MIN_DATE, 本規則可估算之最早報告日(聯邦假日之計算以1986年以後之規則為準: 1986起之馬丁路德金日)
let MIN_DATE = '1986-01-01'

//UNPUBLISHABLE_FRIDAY, 公布日不可表示之週之週五: 西曆10000年元旦為週六, 其放假日為本日, 使該週之公布順延至10000-01-03, 超出0000~9999年
let UNPUBLISHABLE_FRIDAY = '9999-12-31'

//RELEASE_HOUR、RELEASE_MINUTE, 公布之美東時間
let RELEASE_HOUR = 15
let RELEASE_MINUTE = 30


//nthWeekday, 某年某月(1~12)第n個(1起)星期dow(0為週日)之日期
let nthWeekday = (y, m, dow, n) => {
    let first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
    let day = 1 + ((dow - first + 7) % 7) + (n - 1) * 7
    return fromMs(Date.UTC(y, m - 1, day))
}

//lastWeekday, 某年某月(1~12)最後一個星期dow(0為週日)之日期: 自該月末日(wsemi之getMonthLastDay)回推
let lastWeekday = (y, m, dow) => {
    let last = getMonthLastDay(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`)
    return addDay(last, -((weekday(last) - dow + 7) % 7))
}

//observed, 固定日期之假日(月, 日)遇週六移至前一日(週五)、遇週日移至次日(週一)
let observed = (y, m, d) => {
    let s = fromMs(Date.UTC(y, m - 1, d))
    let w = weekday(s)
    if (w === 6) {
        return addDay(s, -1)
    }
    if (w === 0) {
        return addDay(s, 1)
    }
    return s
}


//holidayCache, 各年之假日集合
let holidayCache = new Map()

/**
 * 某年之美國聯邦假日(以放假日計：固定日期之假日遇週六移至前一日、遇週日移至次日；內部使用)：元旦、馬丁路德金日(1月第三個週一)、總統日(2月第三個週一)、國殤日(5月最後一個週一)、六月節(6月19日，2021年起)、獨立紀念日、勞動節(9月第一個週一)、哥倫布日(10月第二個週一)、退伍軍人節(11月11日)、感恩節(11月第四個週四)、聖誕節。1月1日遇週六者，放假日為前一年12月31日(併入前一年之集合)。
 *
 * @function holidaysOfYear
 * @param {Number} y - 年份
 * @returns {Set} 回傳該年內之放假日('YYYY-MM-DD')
 */
let holidaysOfYear = (y) => {
    if (holidayCache.has(y)) {
        return holidayCache.get(y)
    }
    let s = new Set()
    s.add(observed(y, 1, 1))
    s.add(nthWeekday(y, 1, 1, 3))
    s.add(nthWeekday(y, 2, 1, 3))
    s.add(lastWeekday(y, 5, 1))
    if (y >= 2021) {
        s.add(observed(y, 6, 19))
    }
    s.add(observed(y, 7, 4))
    s.add(nthWeekday(y, 9, 1, 1))
    s.add(nthWeekday(y, 10, 1, 2))
    s.add(observed(y, 11, 11))
    s.add(nthWeekday(y, 11, 4, 4))
    s.add(observed(y, 12, 25))
    //明年元旦遇週六, 放假日為本年12月31日
    let ny = observed(y + 1, 1, 1)
    if (yearOf(ny) === y) {
        s.add(ny)
    }
    //本年元旦遇週六, 放假日在前一年(observed已回傳前一年之12月31日): 不屬本年之集合
    for (let d of [...s]) {
        if (yearOf(d) !== y) {
            s.delete(d)
        }
    }
    holidayCache.set(y, s)
    return s
}

//isHoliday, 是否為美國聯邦假日(放假日)
let isHoliday = (d) => holidaysOfYear(yearOf(d)).has(d)

//isBusinessDay, 是否為營業日(週一至週五且非聯邦假日)
let isBusinessDay = (d) => {
    let w = weekday(d)
    return w >= 1 && w <= 5 && !isHoliday(d)
}


/**
 * 估算報告日之公布日(美東日期；內部使用)：公布日 = 報告日當週之週五，再依該週週三至週五之聯邦假日數n，順延n個營業日。例：週四為假日(感恩節)則週五順延為次週一；週五為假日(聖誕節)則順延為次週一；週三為假日(退伍軍人節)則週五順延為次週一。週一與週二之假日不順延：週一之假日在報告日(週二)之前；週二為假日時報告日改為週一(實測2023-07-03，週二為獨立紀念日)，其公布仍在當週之週五(實測2023-07-07)。
 *
 * @function releaseDateOf
 * @param {String} date - 報告日'YYYY-MM-DD'(須為週一至週五，且為1986-01-01以後)
 * @returns {String} 回傳公布日'YYYY-MM-DD'；date為不存在或非標準寫法之字串、或公布日超出西曆9999年(date所在週之週五為9999-12-31)時回傳''
 */
let releaseDateOf = (date) => {
    let w = weekday(date)
    let friday = addDay(date, 5 - w)
    if (friday === UNPUBLISHABLE_FRIDAY) {
        return ''
    }
    let tuesday = addDay(date, 2 - w)
    let n = 0
    //該週之週三至週五: 以固定之三步走訪, 不以日期字串之大小為迴圈終止條件(超出9999-12-31或date無效時addDay回''，''之比較恆成立而永不終止)
    for (let i = 1; i <= 3; i++) {
        if (isHoliday(addDay(tuesday, i))) {
            n++
        }
    }
    let r = friday
    while (n > 0) {
        r = addDay(r, 1)
        if (isBusinessDay(r)) {
            n--
        }
    }
    return r
}


//etOffsetMinutes, 某日(美東日期)正午時美東與UTC之差(分鐘, 如-300為UTC-5; 以Intl之America/New_York判定日光節約, 15:30不會落在轉換時刻)
let etOffsetMinutes = (d) => etOffsetAt(toMs(d) + 12 * 3600 * 1000)

/**
 * 估算報告日之公布時刻(內部使用)：公布日(releaseDateOf)之美東時間15:30，以UTC之ISO字串表示。
 *
 * @function getRelease
 * @param {String} date - 報告日'YYYY-MM-DD'
 * @returns {Object} 回傳 { releaseDate, releaseAt }，releaseDate為公布日(美東日期)，releaseAt為公布時刻(ISO 8601 UTC，如'2026-11-30T20:30:00.000Z')；報告日不合格(非曆日字串、早於1986-01-01、週六或週日、晚於9999-12-24而公布日超出西曆9999年)時拋錯，訊息不帶輸入值
 */
let getRelease = (date) => {
    if (!isDate(date)) {
        throw new Error('invalid date: must be a date string YYYY-MM-DD')
    }
    if (date < MIN_DATE) {
        throw new Error(`invalid date: must be ${MIN_DATE} or later`)
    }
    let w = weekday(date)
    if (w === 0 || w === 6) {
        throw new Error('invalid date: must be a weekday (Monday to Friday)')
    }
    let releaseDate = releaseDateOf(date)
    if (releaseDate === '') {
        throw new Error('invalid date: must be 9999-12-24 or earlier')
    }
    let at = toMs(releaseDate) + (RELEASE_HOUR * 60 + RELEASE_MINUTE - etOffsetMinutes(releaseDate)) * 60000
    return { releaseDate, releaseAt: new Date(at).toISOString() }
}


/**
 * 某年最後一份報告之報告日(內部使用)：該年最後一個週二；該週二為聯邦假日者為其前一日(週一，實測2018-12-24)。
 *
 * @function lastReportDateOf
 * @param {Number} y - 年份(1986以後)
 * @returns {String} 回傳'YYYY-MM-DD'
 */
let lastReportDateOf = (y) => {
    let d = lastWeekday(y, 12, 2)
    if (isHoliday(d)) {
        d = addDay(d, -1)
    }
    return d
}


/**
 * 某年最後一份報告之估算公布時刻(毫秒；內部使用；供開放中之年之判斷)。
 *
 * @function yearReleaseEndMs
 * @param {Number} y - 年份(1986以後)
 * @returns {Number} 回傳毫秒
 */
let yearReleaseEndMs = (y) => Date.parse(getRelease(lastReportDateOf(y)).releaseAt)


export { MIN_DATE, holidaysOfYear, isHoliday, isBusinessDay, releaseDateOf, getRelease, lastReportDateOf, yearReleaseEndMs }
export default getRelease

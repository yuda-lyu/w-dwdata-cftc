import isday from 'wsemi/src/isday.mjs'


//美東時間之時鐘(內部使用; 單一擁有者): CFTC之報告日、公布日與公布時刻皆依美東時間(America/New_York, 含日光節約); 以Node內建之Intl判定時差(須含完整ICU, 官方發行版皆有)


//dtfOffset, 時差之格式器('GMT-05:00'形)
let dtfOffset = null

//dtfDay, 日期之格式器(en-CA為'YYYY-MM-DD')
let dtfDay = null


/**
 * 某時刻於美東之時差(分鐘，如-300為UTC-5、-240為UTC-4；內部使用)。
 *
 * @function etOffsetAt
 * @param {Number} ms - 時刻(毫秒)
 * @returns {Number} 回傳時差分鐘數；無法取得時拋錯(Node缺ICU之時區資料)
 */
let etOffsetAt = (ms) => {
    if (dtfOffset === null) {
        dtfOffset = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
    }
    let parts = dtfOffset.formatToParts(new Date(ms))
    let p = parts.find((x) => x.type === 'timeZoneName')
    let m = p ? /^GMT([+-])(\d{2}):(\d{2})$/.exec(p.value) : null
    if (m === null) {
        throw new Error('can not get the offset of America/New_York')
    }
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}


/**
 * 美東之日期(內部使用)。
 *
 * @function etDayOf
 * @param {Number} ms - 時刻(毫秒)
 * @returns {String} 回傳'YYYY-MM-DD'
 */
let etDayOf = (ms) => {
    if (dtfDay === null) {
        dtfDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    }
    let ps = dtfDay.formatToParts(new Date(ms))
    let g = (t) => ps.find((x) => x.type === t).value
    return `${g('year')}-${g('month')}-${g('day')}`
}


/**
 * 美東某日00:00之時刻(毫秒；內部使用)：日光節約之轉換在凌晨2點，00:00之時差取該時刻之時差(候選-240與-300中使該時刻恰為該日00:00者)。
 *
 * @function etMidnightOf
 * @param {String} day - 'YYYY-MM-DD'
 * @returns {Number} 回傳毫秒；day非有效日期時為NaN
 */
let etMidnightOf = (day) => {
    if (!isday(day)) {
        return NaN
    }
    let base = Date.parse(`${day}T00:00:00Z`)
    for (let off of [-300, -240]) {
        let t = base - off * 60000
        if (etOffsetAt(t) === off) {
            return t
        }
    }
    return NaN
}


//etClock, 供w-dwdata-source之鉤子(clock: { dayOf, midnightOf })
let etClock = Object.freeze({
    dayOf: etDayOf,
    midnightOf: etMidnightOf,
})


export { etOffsetAt, etDayOf, etMidnightOf, etClock }
export default etClock

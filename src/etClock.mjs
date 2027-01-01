import isday from 'wsemi/src/isday.mjs'
import date2dayTZ from 'wsemi/src/date2dayTZ.mjs'
import time2msTZ from 'wsemi/src/time2msTZ.mjs'


//美東時間之時鐘(內部使用; 單一擁有者): CFTC之報告日、公布日與公布時刻皆依美東時間(America/New_York, 含日光節約); 時刻與牆鐘之換算一律用wsemi(date2dayTZ、time2msTZ, 內建Intl之時區資料, 不依執行環境之時區; 須含完整ICU, 官方發行版皆有)


//ET_ZONE, 美東之IANA時區
let ET_ZONE = 'America/New_York'


/**
 * 美東牆鐘時間之時刻(毫秒；內部使用)。
 *
 * @function etMsOf
 * @param {String} t - 美東牆鐘時間'YYYY-MM-DD'(視為00:00:00)或'YYYY-MM-DDTHH:mm:ss'
 * @returns {Number} 回傳毫秒；無法取得時拋錯(Node缺ICU之時區資料，或t不是牆鐘時間)
 */
let etMsOf = (t) => {
    let ms = time2msTZ(t, ET_ZONE)
    if (ms === null) {
        throw new Error(`can not get the offset of ${ET_ZONE}`)
    }
    return ms
}


/**
 * 美東之日期(內部使用)。
 *
 * @function etDayOf
 * @param {Number} ms - 時刻(毫秒)
 * @returns {String} 回傳'YYYY-MM-DD'；無法取得時拋錯(ms不是數字或不是時刻、年份超出0000~9999，或Node缺ICU之時區資料)
 */
let etDayOf = (ms) => {
    //只收數字(毫秒): date2dayTZ另收Date物件, 不在本鉤子之契約內; 字串(含數字字串)則該函數亦回''
    let day = typeof ms === 'number' ? date2dayTZ(ms, ET_ZONE) : ''
    if (day === '') {
        throw new Error(`can not get the date of ${ET_ZONE}`)
    }
    return day
}


/**
 * 美東某日00:00之時刻(毫秒；內部使用)：日光節約之轉換在凌晨2點，轉換日之00:00取轉換前之時差。
 *
 * @function etMidnightOf
 * @param {String} day - 'YYYY-MM-DD'
 * @returns {Number} 回傳毫秒；day非有效日期時為NaN
 */
let etMidnightOf = (day) => (isday(day) ? etMsOf(day) : NaN)


//etClock, 供w-dwdata-source之鉤子(clock: { dayOf, midnightOf })
let etClock = Object.freeze({
    dayOf: etDayOf,
    midnightOf: etMidnightOf,
})


export { etMsOf, etDayOf, etMidnightOf, etClock }
export default etClock

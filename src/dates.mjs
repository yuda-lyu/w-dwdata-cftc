import isday from 'wsemi/src/isday.mjs'


//曆日字串('YYYY-MM-DD')之運算(內部使用; 單一擁有者): 不涉本機時區, 字串之大小順序即日期順序
//加減日與月末日不在本套件自寫, 一律用wsemi之addDay、getMonthLastDay(無效之輸入或年份超出0000~9999回傳''); 此處只留wsemi尚無之星期與毫秒換算


//MIN_YEAR, 資料合理性之最小年份: 本套件所收之TFF資料集自2006年起, 公布日之估算自1986年起(release.mjs之MIN_DATE); 早於1900年之日期必非本來源之資料, 視為不合格之值
let MIN_YEAR = 1900

//isDate, 是否為存在之曆日字串(同wsemi之isday: 標準寫法'YYYY-MM-DD')且年份在MIN_YEAR以後
let isDate = (v) => isday(v) && Number(v.slice(0, 4)) >= MIN_YEAR

//toMs, 'YYYY-MM-DD'之UTC 00:00毫秒
let toMs = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))

//fromMs, UTC毫秒之'YYYY-MM-DD'
let fromMs = (ms) => new Date(ms).toISOString().slice(0, 10)

//weekday, 星期(0為週日, 1為週一, ... 6為週六)
let weekday = (d) => new Date(toMs(d)).getUTCDay()

//yearOf, 年份(數字)
let yearOf = (d) => Number(d.slice(0, 4))

//maxDay, 較晚之日期
let maxDay = (a, b) => (a >= b ? a : b)


export { MIN_YEAR, isDate, toMs, fromMs, weekday, yearOf, maxDay }
export default isDate

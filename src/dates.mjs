import isday from 'wsemi/src/isday.mjs'


//曆日字串('YYYY-MM-DD')之運算(內部使用; 單一擁有者): 不涉本機時區, 字串之大小順序即日期順序


//MIN_YEAR, 可接受之最小年份(來源最早之資料為2006, 舊版資料集更早; 排除0000~1899年, 免得dayjs等把兩位數年份解為1900年代)
let MIN_YEAR = 1900

//isDate, 是否為存在之曆日字串且年份在1900以後
let isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(0, 4)) >= MIN_YEAR && isday(v)

//toMs, 'YYYY-MM-DD'之UTC 00:00毫秒
let toMs = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))

//fromMs, UTC毫秒之'YYYY-MM-DD'
let fromMs = (ms) => new Date(ms).toISOString().slice(0, 10)

//addDays, 加減日數
let addDays = (d, n) => fromMs(toMs(d) + n * 86400000)

//weekday, 星期(0為週日, 1為週一, ... 6為週六)
let weekday = (d) => new Date(toMs(d)).getUTCDay()

//yearOf, 年份(數字)
let yearOf = (d) => Number(d.slice(0, 4))

//maxDay, 較晚之日期
let maxDay = (a, b) => (a >= b ? a : b)


export { MIN_YEAR, isDate, toMs, fromMs, addDays, weekday, yearOf, maxDay }
export default isDate

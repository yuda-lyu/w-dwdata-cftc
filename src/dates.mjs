import isday from 'wsemi/src/isday.mjs'


//曆日字串('YYYY-MM-DD')之判斷(內部使用; 單一擁有者): 不涉本機時區, 字串之大小順序即日期順序
//曆法運算與時區換算不在本套件自寫, 一律用wsemi(addDay、getDayOfWeek、getMonthNthDayOfWeek、date2dayTZ、time2msTZ)


//MIN_YEAR, 資料合理性之最小年份: 本套件所收之TFF資料集自2006年起, 公布日之估算自1986年起(release.mjs之MIN_DATE); 早於1900年之日期必非本來源之資料, 視為不合格之值
let MIN_YEAR = 1900

//isDate, 是否為存在之曆日字串(同wsemi之isday: 標準寫法'YYYY-MM-DD')且年份在MIN_YEAR以後
let isDate = (v) => isday(v) && Number(v.slice(0, 4)) >= MIN_YEAR

//yearOf, 年份(數字)
let yearOf = (d) => Number(d.slice(0, 4))

//maxDay, 較晚之日期
let maxDay = (a, b) => (a >= b ? a : b)


export { MIN_YEAR, isDate, yearOf, maxDay }
export default isDate

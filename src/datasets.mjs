import isestr from 'wsemi/src/isestr.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import istime from 'wsemi/src/istime.mjs'
import { isDate } from './dates.mjs'


//資料集之描述與列之欄位(內部使用; 單一擁有者): 資料集(Socrata之resource代號)、來源欄位(JSON之鍵)與回傳之列之欄位之對照、來源之一列之轉換、年單位之本體(存檔之內容)之組成與驗證
//來源: 美國商品期貨交易委員會(CFTC)公開報告之Socrata API, 'https://publicreporting.cftc.gov/resource/<代號>.json'; JSON之各欄值皆為字串, 值為空者該鍵不出現(2026-12-02實測)


//DATASETS, 可用之資料集(opt.dataset): 兩者之欄位完全相同(各90欄, 實測); 其餘資料集(Legacy、Disaggregated)之欄位不同, 未收
//tff為'TFF - Futures Only'(只含期貨), tffCombined為'TFF - Combined'(期貨與選擇權合併)
let DATASETS = Object.freeze({
    tff: Object.freeze({ key: 'tff', id: 'gpe5-46if', folder: 'tff', title: 'TFF - Futures Only' }),
    tffCombined: Object.freeze({ key: 'tffCombined', id: 'yw9f-hn96', folder: 'tffCombined', title: 'TFF - Combined' }),
})

//isDatasetKey, 是否為可用之資料集鍵(以自有屬性判定, 'constructor'等原型鏈成員不算)
let isDatasetKey = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(DATASETS, v)


//TEXT_FIELDS, 文字欄: [回傳之鍵, 來源之鍵, 必要, 去首尾空白]; 市場名稱(market)逐字保留(內含雙空白, 如'MICRO ETHER  - CHICAGO MERCANTILE EXCHANGE'), 其餘去首尾空白(來源之交易所代號有'CME'與'CME '兩種寫法, 商品代號有'133 ')
//date由來源之'YYYY-MM-DDT00:00:00.000'取前10字元; createdAt與updatedAt為Socrata之列級系統欄位(':created_at'、':updated_at'), 見README之公布日
let TEXT_FIELDS = [
    ['date', 'report_date_as_yyyy_mm_dd', true, true],
    ['code', 'cftc_contract_market_code', true, true],
    ['market', 'market_and_exchange_names', true, false],
    ['id', 'id', true, true],
    ['week', 'yyyy_report_week_ww', false, true],
    ['contractName', 'contract_market_name', false, true],
    ['exchange', 'cftc_market_code', false, true],
    ['region', 'cftc_region_code', false, true],
    ['commodityCode', 'cftc_commodity_code', false, true],
    ['commodityName', 'commodity_name', false, true],
    ['units', 'contract_units', false, true],
    ['subgroupCode', 'cftc_subgroup_code', false, true],
    ['commodity', 'commodity', false, true],
    ['subgroup', 'commodity_subgroup_name', false, true],
    ['group', 'commodity_group_name', false, true],
    ['scope', 'futonly_or_combined', false, true],
]

//STAMP_FIELDS, Socrata之列級系統欄位(列被建立與最後更新之時刻, ISO 8601 UTC)
let STAMP_FIELDS = [
    ['createdAt', ':created_at'],
    ['updatedAt', ':updated_at'],
]

//NUM_FIELDS, 數值欄: [回傳之鍵, 來源之鍵]; 依來源之欄序(各組之來源鍵之尾碼不一致, 如asset_mgr_positions_long無_all、tot_rept_positions_short無_all, 故逐一列出)
//Dealer=交易商、AssetMgr=資產管理機構、LevMoney=槓桿基金、OtherRept=其他申報者、TotRept=申報者合計、NonRept=未申報者(小額部位)
let NUM_FIELDS = [
    ['openInterest', 'open_interest_all'],
    ['dealerLong', 'dealer_positions_long_all'],
    ['dealerShort', 'dealer_positions_short_all'],
    ['dealerSpread', 'dealer_positions_spread_all'],
    ['assetMgrLong', 'asset_mgr_positions_long'],
    ['assetMgrShort', 'asset_mgr_positions_short'],
    ['assetMgrSpread', 'asset_mgr_positions_spread'],
    ['levMoneyLong', 'lev_money_positions_long'],
    ['levMoneyShort', 'lev_money_positions_short'],
    ['levMoneySpread', 'lev_money_positions_spread'],
    ['otherReptLong', 'other_rept_positions_long'],
    ['otherReptShort', 'other_rept_positions_short'],
    ['otherReptSpread', 'other_rept_positions_spread'],
    ['totReptLong', 'tot_rept_positions_long_all'],
    ['totReptShort', 'tot_rept_positions_short'],
    ['nonReptLong', 'nonrept_positions_long_all'],
    ['nonReptShort', 'nonrept_positions_short_all'],
    ['changeOpenInterest', 'change_in_open_interest_all'],
    ['changeDealerLong', 'change_in_dealer_long_all'],
    ['changeDealerShort', 'change_in_dealer_short_all'],
    ['changeDealerSpread', 'change_in_dealer_spread_all'],
    ['changeAssetMgrLong', 'change_in_asset_mgr_long'],
    ['changeAssetMgrShort', 'change_in_asset_mgr_short'],
    ['changeAssetMgrSpread', 'change_in_asset_mgr_spread'],
    ['changeLevMoneyLong', 'change_in_lev_money_long'],
    ['changeLevMoneyShort', 'change_in_lev_money_short'],
    ['changeLevMoneySpread', 'change_in_lev_money_spread'],
    ['changeOtherReptLong', 'change_in_other_rept_long'],
    ['changeOtherReptShort', 'change_in_other_rept_short'],
    ['changeOtherReptSpread', 'change_in_other_rept_spread'],
    ['changeTotReptLong', 'change_in_tot_rept_long_all'],
    ['changeTotReptShort', 'change_in_tot_rept_short'],
    ['changeNonReptLong', 'change_in_nonrept_long_all'],
    ['changeNonReptShort', 'change_in_nonrept_short_all'],
    ['pctOpenInterest', 'pct_of_open_interest_all'],
    ['pctDealerLong', 'pct_of_oi_dealer_long_all'],
    ['pctDealerShort', 'pct_of_oi_dealer_short_all'],
    ['pctDealerSpread', 'pct_of_oi_dealer_spread_all'],
    ['pctAssetMgrLong', 'pct_of_oi_asset_mgr_long'],
    ['pctAssetMgrShort', 'pct_of_oi_asset_mgr_short'],
    ['pctAssetMgrSpread', 'pct_of_oi_asset_mgr_spread'],
    ['pctLevMoneyLong', 'pct_of_oi_lev_money_long'],
    ['pctLevMoneyShort', 'pct_of_oi_lev_money_short'],
    ['pctLevMoneySpread', 'pct_of_oi_lev_money_spread'],
    ['pctOtherReptLong', 'pct_of_oi_other_rept_long'],
    ['pctOtherReptShort', 'pct_of_oi_other_rept_short'],
    ['pctOtherReptSpread', 'pct_of_oi_other_rept_spread'],
    ['pctTotReptLong', 'pct_of_oi_tot_rept_long_all'],
    ['pctTotReptShort', 'pct_of_oi_tot_rept_short'],
    ['pctNonReptLong', 'pct_of_oi_nonrept_long_all'],
    ['pctNonReptShort', 'pct_of_oi_nonrept_short_all'],
    ['tradersTotal', 'traders_tot_all'],
    ['tradersDealerLong', 'traders_dealer_long_all'],
    ['tradersDealerShort', 'traders_dealer_short_all'],
    ['tradersDealerSpread', 'traders_dealer_spread_all'],
    ['tradersAssetMgrLong', 'traders_asset_mgr_long_all'],
    ['tradersAssetMgrShort', 'traders_asset_mgr_short_all'],
    ['tradersAssetMgrSpread', 'traders_asset_mgr_spread'],
    ['tradersLevMoneyLong', 'traders_lev_money_long_all'],
    ['tradersLevMoneyShort', 'traders_lev_money_short_all'],
    ['tradersLevMoneySpread', 'traders_lev_money_spread'],
    ['tradersOtherReptLong', 'traders_other_rept_long_all'],
    ['tradersOtherReptShort', 'traders_other_rept_short'],
    ['tradersOtherReptSpread', 'traders_other_rept_spread'],
    ['tradersTotReptLong', 'traders_tot_rept_long_all'],
    ['tradersTotReptShort', 'traders_tot_rept_short_all'],
    ['concGross4Long', 'conc_gross_le_4_tdr_long'],
    ['concGross4Short', 'conc_gross_le_4_tdr_short'],
    ['concGross8Long', 'conc_gross_le_8_tdr_long'],
    ['concGross8Short', 'conc_gross_le_8_tdr_short'],
    ['concNet4Long', 'conc_net_le_4_tdr_long_all'],
    ['concNet4Short', 'conc_net_le_4_tdr_short_all'],
    ['concNet8Long', 'conc_net_le_8_tdr_long_all'],
    ['concNet8Short', 'conc_net_le_8_tdr_short_all'],
]

//KEYS, 回傳之列之欄位次序(不含讀取時加上之releaseDate、releaseAt)
let KEYS = [...TEXT_FIELDS.map((f) => f[0]), ...STAMP_FIELDS.map((f) => f[0]), ...NUM_FIELDS.map((f) => f[0])]

//SOURCE_KEYS, 本套件取用之來源鍵(含系統欄位; 依此次序存入本體)
let SOURCE_KEYS = [...TEXT_FIELDS.map((f) => f[1]), ...STAMP_FIELDS.map((f) => f[1]), ...NUM_FIELDS.map((f) => f[1])]


let reSrcDate = /^(\d{4}-\d{2}-\d{2})T00:00:00(\.0+)?$/
let reNum = /^-?\d+(\.\d+)?$/
let reStamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/
let reCode = /^[0-9A-Za-z+]{6}$/
let reCtrl = /[\u0000-\u001f\u007f]/ // eslint-disable-line no-control-regex


//toNum, 數值欄之轉換: 數值或十進位數字字串轉為數值, 轉換後須為有限數; 其餘(未給、空字串、無法轉者、超出可表示之範圍者)為null(不補值)
let toNum = (v) => {
    let n = null
    if (typeof v === 'number') {
        n = v
    }
    else if (typeof v === 'string' && reNum.test(v.trim())) {
        n = Number(v.trim())
    }
    return Number.isFinite(n) ? n : null
}


//isStamp, 是否為列級系統欄位之時刻: ISO 8601 UTC(秒之小數至多9位), 且日期與時分秒真實存在(wsemi之istime, 依格里曆之閏年)
let isStamp = (v) => typeof v === 'string' && reStamp.test(v) && istime(v.slice(0, 19))


/**
 * 來源之一列轉為回傳之列(內部使用)。必要之文字欄(date、code、market、id)須為合格之字串：date為'YYYY-MM-DDT00:00:00.000'(存在之曆日)、code為6個英數字或加號、其餘為非空字串；任一文字欄含控制字元(指U+0000～U+001F與U+007F；其他字元照收並保留)即不合格。非必要之文字欄未給或空字串為null。數值欄以toNum轉換(未給、空字串、無法轉與超出可表示之範圍者為null)。createdAt與updatedAt為Socrata之系統欄位，不是ISO 8601 UTC之字串，或其日期、時分秒不存在(如2月30日、25時)者為null。來源多出之鍵略過。
 *
 * @function rawToRow
 * @param {*} raw - 來源之一列(JSON物件)
 * @returns {Object|null} 合格時回傳列(鍵依KEYS之次序)，不合格時回傳null
 */
let rawToRow = (raw) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        return null
    }
    let row = {}
    for (let [k, src, required, trim] of TEXT_FIELDS) {
        let v = raw[src]
        if (v === undefined || v === null) {
            if (required) {
                return null
            }
            row[k] = null
            continue
        }
        if (typeof v !== 'string' || reCtrl.test(v)) {
            return null
        }
        let s = trim ? v.trim() : v
        if (s === '' || (!trim && s.trim() === '')) {
            if (required) {
                return null
            }
            row[k] = null
            continue
        }
        if (k === 'date') {
            let m = reSrcDate.exec(s)
            if (m === null || !isDate(m[1])) {
                return null
            }
            s = m[1]
        }
        else if (k === 'code') {
            if (!reCode.test(s)) {
                return null
            }
        }
        row[k] = s
    }
    for (let [k, src] of STAMP_FIELDS) {
        let v = raw[src]
        row[k] = isStamp(v) ? v : null
    }
    for (let [k, src] of NUM_FIELDS) {
        row[k] = toNum(raw[src])
    }
    return row
}


/**
 * 來源之一列取出本套件取用之鍵(內部使用；存檔之內容)：依SOURCE_KEYS之次序，只取來源有給之鍵(值為空而來源不輸出之鍵仍不給)，值原樣保留(來源之字串)；Socrata之':id'、':version'與其他未知之鍵不取。
 *
 * @function pickRaw
 * @param {Object} raw - 來源之一列
 * @returns {Object} 回傳新物件
 */
let pickRaw = (raw) => {
    let o = {}
    for (let k of SOURCE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(raw, k)) {
            o[k] = raw[k]
        }
    }
    return o
}


/**
 * 一年之本體(內部使用)：pickRaw後之各列依報告日遞增之JSON陣列(UTF-8)；同內容必得同位元組。
 *
 * @function serRaws
 * @param {Array} raws - pickRaw之各列(已依報告日遞增)
 * @returns {Buffer} 回傳本體
 */
let serRaws = (raws) => Buffer.from(JSON.stringify(raws), 'utf8')


/**
 * 驗證並解析一年之本體(內部使用；鉤子checkStored用之)。合格之條件：UTF-8之JSON陣列且至少一列；每列為一般物件、鍵皆在SOURCE_KEYS之內、rawToRow合格；報告日皆在該年(key)、嚴格遞增(同一報告日不得兩列)；識別(id)不重複；代號(sel為代號者)或市場名稱(sel為名稱者)與指定相符；且依serRaws重組後與本體逐位元組相同(次序與鍵序為正規形)。
 *
 * @function parseBody
 * @param {Buffer} body - 本體
 * @param {String} key - 單位鍵(年'YYYY')
 * @param {Object} sel - 市場之指定 { kind: 'code', code } 或 { kind: 'name', name }
 * @returns {Object|null} 合格時回傳 { raws, rows }(兩者依報告日遞增、逐列對應)，不合格時回傳null
 */
let parseBody = (body, key, sel) => {
    let j = null
    try {
        j = JSON.parse(body.toString('utf8'))
    }
    catch (err) {
        return null
    }
    if (!Array.isArray(j) || j.length === 0) {
        return null
    }
    let raws = []
    let rows = []
    let ids = new Set()
    let prev = ''
    for (let x of j) {
        if (!isPlainObj(x)) {
            return null //未知之鍵由末段之正規形比對攔下(pickRaw不取之)
        }
        let row = rawToRow(x)
        if (row === null || row.date.slice(0, 4) !== key || row.date <= prev || ids.has(row.id)) {
            return null
        }
        if (sel.kind === 'code' ? row.code !== sel.code : row.market !== sel.name) {
            return null
        }
        ids.add(row.id)
        prev = row.date
        raws.push(x)
        rows.push(row)
    }
    if (!serRaws(raws.map(pickRaw)).equals(body)) {
        return null
    }
    return { raws, rows }
}


/**
 * 契約代碼之資料夾名(內部使用)：代碼之'+'換為'_'(代碼只含英數字與'+'，故一對一；資料夾名只收英數與'.'、'-'、'_')。
 *
 * @function folderOfCode
 * @param {String} code - 契約代碼(parseMarket之結果)
 * @returns {String} 回傳資料夾名
 */
let folderOfCode = (code) => code.replace(/\+/g, '_')


/**
 * 解析市場之指定(內部使用)：6個英數字或加號者為CFTC契約代碼(轉大寫)；含' - '者(allowName為true時)為市場名稱(market_and_exchange_names，逐字比對，如'BITCOIN - CHICAGO MERCANTILE EXCHANGE'；至多200字元，不含控制字元U+0000～U+001F與U+007F)；其餘不合格。訊息固定、不帶輸入值。
 *
 * @function parseMarket
 * @param {*} v - 市場之指定
 * @param {Boolean} allowName - 是否接受市場名稱
 * @returns {Object} 回傳 { kind: 'code', code } 或 { kind: 'name', name }；不合格時拋錯
 */
let parseMarket = (v, allowName) => {
    if (isestr(v) && reCode.test(v)) {
        return { kind: 'code', code: v.toUpperCase() }
    }
    if (allowName && isestr(v) && v.length <= 200 && v.includes(' - ') && !reCtrl.test(v)) {
        return { kind: 'name', name: v }
    }
    throw new Error(allowName ? 'invalid market: must be a 6-character CFTC contract market code or a market_and_exchange_names' : 'invalid code: must be a 6-character CFTC contract market code')
}


export { DATASETS, isDatasetKey, TEXT_FIELDS, STAMP_FIELDS, NUM_FIELDS, KEYS, SOURCE_KEYS, reCode, toNum, rawToRow, pickRaw, serRaws, parseBody, folderOfCode, parseMarket }
export default rawToRow

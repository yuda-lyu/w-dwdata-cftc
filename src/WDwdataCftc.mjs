import { downloadCot, saveCot, syncCot, readCot, listMarkets } from './cot.mjs'
import { getRelease } from './release.mjs'


/**
 * 建立美國商品期貨交易委員會(CFTC)「交易人持倉報告」(Commitments of Traders，COT)之下載、存檔、同步與讀取之函數：金融期貨之機構分類持倉(TFF：總未平倉，及交易商、資產管理機構、槓桿基金、其他申報者、未申報者之多單、空單、價差單，另含增減、占比、交易人數與集中度)，例如芝商所(CME)比特幣與以太幣期貨。
 * downloadCot(market, dateStart, dateEnd, opt)下載期間之各列；saveCot(name, code, opt)下載並以每年一個單位存檔(可續抓、補抓)；syncCot(name, code, opt)建立定時同步任務{ run, stop }；readCot(fdData, name, code, opt)讀取已存之各列；listMarkets(opt)列出市場(代號、名稱、期間、列數)；getRelease(date)估算某報告日之公布日與公布時刻。
 * 來源為CFTC公開報告之Socrata API('https://publicreporting.cftc.gov/')，不需金鑰；請求、重試、節制、單位存檔與補抓由w-dwdata-source負責。各列之date為報告日(部位之日，通常為週二)，**資料於其後之週五美東時間15:30才公布**，回測須以公布日(releaseDate、releaseAt，或createdAt)對位，見README。
 *
 * @function WDwdataCftc
 * @returns {Object} 回傳物件 { downloadCot, saveCot, syncCot, readCot, listMarkets, getRelease }
 * @example
 *
 * import WDwdataCftc from 'w-dwdata-cftc'
 *
 * let wdd = WDwdataCftc()
 *
 * //找市場(代號)
 * let ms = await wdd.listMarkets({ like: 'BITCOIN' })
 * // => [..., { code: '133741', market: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE', dateFrom: '2018-04-10', dateTo: '2026-11-24', n: 451 }, ...](依代號排序)
 *
 * //下載芝商所比特幣期貨2026年7月之持倉報告
 * let rows = await wdd.downloadCot('133741', '2026-07-01', '2026-07-31')
 * console.log(rows[0].date, rows[0].openInterest, rows[0].levMoneyLong, rows[0].levMoneyShort, rows[0].releaseDate)
 *
 * //存檔(續抓、補抓): ./data/cme_btc/cftc/tff/133741/<年>.body.gz
 * let r = await wdd.saveCot('cme_btc', '133741', { fdData: './data', dayStart: '2018-01-01' })
 * console.log(r.status, r.failed)
 * let saved = await wdd.readCot('./data', 'cme_btc', '133741')
 *
 */
let WDwdataCftc = () => {
    let r = {
        downloadCot,
        saveCot,
        syncCot,
        readCot,
        listMarkets,
        getRelease,
    }
    return r
}


export default WDwdataCftc

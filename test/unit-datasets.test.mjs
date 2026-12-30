import assert from 'assert'
import { DATASETS, isDatasetKey, KEYS, SOURCE_KEYS, NUM_FIELDS, TEXT_FIELDS, toNum, rawToRow, pickRaw, serRaws, parseBody, folderOfCode, parseMarket } from '../src/datasets.mjs'
import { fx, fxJson } from './tools/socrata.mjs'


//規格: sgud/rule/rulebook.md 之 CF-ROW(欄位與解析)、CF-BODY(年單位之本體)、CF-MKT(市場之指定)
//真實夾具: 來源之原始JSON回應(2026-12-02實查); 原型之測試D1~D10、D13移入(D11、D12為原型之CSV年檔, 隨存檔改為w-dwdata-source之單位檔而改寫為本體之往返與檢核)


let btc = fxJson('raw_133741_20260701_0731.json')
let nano = fxJson('raw_133LM1_20250701_0731.json')
let meth = fxJson('raw_146022_20261117_1124.json')
let NUL = String.fromCharCode(0)
let SOH = String.fromCharCode(1)


describe('unit-datasets', function() {

    it('D1 資料集: tff為TFF - Futures Only(gpe5-46if)、tffCombined為TFF - Combined(yw9f-hn96); 只收自有屬性之鍵', function() {
        assert.strictEqual(DATASETS.tff.id, 'gpe5-46if')
        assert.strictEqual(DATASETS.tffCombined.id, 'yw9f-hn96')
        assert.ok(isDatasetKey('tff') && isDatasetKey('tffCombined'))
        for (let k of ['', 'legacy', 'constructor', 'toString', '__proto__', null, undefined, 1, {}]) {
            assert.ok(!isDatasetKey(k), String(k))
        }
    })

    it('D2 欄位涵蓋: 資料集之90個來源欄(實查之欄位清單)各恰對應一個回傳之鍵, 無多無缺; 另加兩個系統欄位', function() {
        let cols = fx('columns_tff.txt').split(/\r?\n/).filter((l) => l !== '').map((l) => l.split('\t')[0])
        assert.strictEqual(cols.length, 90)
        let mine = SOURCE_KEYS.filter((k) => !k.startsWith(':'))
        assert.deepStrictEqual([...mine].sort(), [...cols].sort())
        assert.strictEqual(new Set(mine).size, 90)
        assert.deepStrictEqual(SOURCE_KEYS.filter((k) => k.startsWith(':')), [':created_at', ':updated_at'])
        assert.strictEqual(KEYS.length, 92)
        assert.strictEqual(new Set(KEYS).size, 92)
        assert.strictEqual(TEXT_FIELDS.length + NUM_FIELDS.length, 90)
        assert.strictEqual(NUM_FIELDS.length, 74)
    })

    it('D3 真實列(芝商所比特幣期貨2026-07-07)之解析: 報告日、代號、市場、機構分類持倉、系統欄位', function() {
        let r = rawToRow(btc[0])
        assert.strictEqual(r.date, '2026-07-07')
        assert.strictEqual(r.code, '133741')
        assert.strictEqual(r.market, 'BITCOIN - CHICAGO MERCANTILE EXCHANGE')
        assert.strictEqual(r.id, '260707133741F')
        assert.strictEqual(r.openInterest, 18832)
        assert.deepStrictEqual([r.dealerLong, r.dealerShort, r.dealerSpread], [6718, 1939, 544])
        assert.deepStrictEqual([r.assetMgrLong, r.assetMgrShort, r.assetMgrSpread], [4790, 2405, 129])
        assert.deepStrictEqual([r.levMoneyLong, r.levMoneyShort, r.levMoneySpread], [4406, 11123, 1219])
        assert.deepStrictEqual([r.otherReptLong, r.otherReptShort, r.otherReptSpread], [197, 361, 8])
        assert.deepStrictEqual([r.nonReptLong, r.nonReptShort], [821, 1104])
        assert.strictEqual(r.changeOpenInterest, 496)
        assert.strictEqual(r.pctDealerLong, 35.7)
        assert.strictEqual(r.pctOpenInterest, 100)
        assert.strictEqual(r.tradersTotal, 117)
        assert.strictEqual(r.concNet8Short, 36.1)
        assert.strictEqual(r.createdAt, '2026-07-10T19:31:01.434Z')
        assert.strictEqual(r.updatedAt, '2026-07-10T19:31:01.434Z')
        assert.deepStrictEqual(Object.keys(r), KEYS)
    })

    it('D4 來源未給之欄(被遮蔽之交易人數)為null, 不補值', function() {
        let r = rawToRow(btc[0])
        assert.strictEqual(r.tradersDealerSpread, null)
        assert.strictEqual(r.tradersAssetMgrSpread, null)
        assert.strictEqual(r.tradersOtherReptSpread, null)
        assert.strictEqual(rawToRow(btc[1]).tradersDealerSpread, 4)
    })

    it('D5 文字欄去首尾空白(交易所代號\'CME \'與\'CME\'同為\'CME\'、商品代號\'133 \'為\'133\'), 市場名稱逐字保留(雙空白、逗號)', function() {
        assert.strictEqual(btc[0].cftc_market_code, 'CME ')
        assert.strictEqual(rawToRow(btc[0]).exchange, 'CME')
        assert.strictEqual(rawToRow(btc[1]).exchange, 'CME')
        assert.strictEqual(rawToRow(btc[0]).commodityCode, '133')
        assert.strictEqual(rawToRow(btc[1]).commodityCode, '133')
        assert.strictEqual(rawToRow(meth[0]).market, 'MICRO ETHER  - CHICAGO MERCANTILE EXCHANGE')
        assert.strictEqual(rawToRow(nano[0]).market, 'Nano Bitcoin  - LMX LABS LLC')
        assert.strictEqual(rawToRow(nano[4]).market, 'Nano Bitcoin  - COINBASE DERIVATIVES, LLC')
    })

    it('D6 同一代號之市場名稱隨交易所改名而變(133LM1: LMX LABS LLC -> COINBASE DERIVATIVES, LLC), 代號不變', function() {
        let rs = nano.map(rawToRow)
        assert.deepStrictEqual([...new Set(rs.map((r) => r.code))], ['133LM1'])
        assert.deepStrictEqual(rs.map((r) => r.date), ['2025-07-01', '2025-07-08', '2025-07-15', '2025-07-22', '2025-07-29'])
        assert.deepStrictEqual(rs.map((r) => r.market.includes('LMX')), [true, true, true, false, false])
    })

    it('D7 數值轉換: 十進位字串與有限數值轉為數值, 其餘(空字串、無法轉者、無限大)為null', function() {
        assert.strictEqual(toNum('16679'), 16679)
        assert.strictEqual(toNum('-2578'), -2578)
        assert.strictEqual(toNum('100.0'), 100)
        assert.strictEqual(toNum(' 35.7 '), 35.7)
        assert.strictEqual(toNum(12), 12)
        for (let v of [undefined, null, '', ' ', '<4', '1,234', '1e3', 'abc', '--1', '0x10', NaN, Infinity, {}, [], true]) {
            assert.strictEqual(toNum(v), null, String(v))
        }
        //十進位寫法而轉換後不是有限數者亦為null; 可表示之最大值照收
        for (let v of [`1${'0'.repeat(400)}`, `-1${'0'.repeat(400)}`, `${'9'.repeat(309)}.5`]) {
            assert.strictEqual(toNum(v), null, `${v.length}字元`)
        }
        assert.strictEqual(toNum(BigInt(Number.MAX_VALUE).toString()), Number.MAX_VALUE)
        assert.strictEqual(rawToRow({ ...btc[0], open_interest_all: `1${'0'.repeat(400)}` }).openInterest, null)
    })

    it('D8 數值欄無法轉者為null, 不使整列不合格', function() {
        let raw = { ...btc[0], open_interest_all: '<4', dealer_positions_long_all: '1,234', lev_money_positions_long: '' }
        let r = rawToRow(raw)
        assert.ok(r !== null)
        assert.strictEqual(r.openInterest, null)
        assert.strictEqual(r.dealerLong, null)
        assert.strictEqual(r.levMoneyLong, null)
        assert.strictEqual(r.levMoneyShort, 11123)
    })

    it('D9 不合格之列(必要欄缺漏、格式不符、控制字元、非物件)為null', function() {
        let bad = [
            null, undefined, 5, 'x', [], [btc[0]],
            { ...btc[0], id: undefined },
            { ...btc[0], id: '' },
            { ...btc[0], market_and_exchange_names: undefined },
            { ...btc[0], market_and_exchange_names: '   ' },
            { ...btc[0], cftc_contract_market_code: undefined },
            { ...btc[0], cftc_contract_market_code: '13374' },
            { ...btc[0], cftc_contract_market_code: '1337411' },
            { ...btc[0], cftc_contract_market_code: '13 741' },
            { ...btc[0], report_date_as_yyyy_mm_dd: undefined },
            { ...btc[0], report_date_as_yyyy_mm_dd: '2026-07-07' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '2026-07-07T01:00:00.000' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '2026-13-07T00:00:00.000' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '2026-02-30T00:00:00.000' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '0099-07-07T00:00:00.000' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '0000-02-29T00:00:00.000' }, //0000年為閏年(wsemi之isday認其存在), 仍早於下限
            { ...btc[0], report_date_as_yyyy_mm_dd: '1899-12-31T00:00:00.000' },
            { ...btc[0], report_date_as_yyyy_mm_dd: '2100-02-29T00:00:00.000' }, //2100年非閏年(百年不閏)
            { ...btc[0], report_date_as_yyyy_mm_dd: 20260707 },
            { ...btc[0], commodity_name: 'A\nB' },
            { ...btc[0], contract_units: `x${NUL}y` },
            { ...btc[0], id: 5 },
        ]
        for (let [i, b] of bad.entries()) {
            assert.strictEqual(rawToRow(b), null, `case ${i}`)
        }
        //下限(1900年)以後之存在曆日(含閏日)為合格
        assert.strictEqual(rawToRow({ ...btc[0], report_date_as_yyyy_mm_dd: '1900-01-01T00:00:00.000' }).date, '1900-01-01')
        assert.strictEqual(rawToRow({ ...btc[0], report_date_as_yyyy_mm_dd: '2024-02-29T00:00:00.000' }).date, '2024-02-29')
        assert.strictEqual(rawToRow({ ...btc[0], report_date_as_yyyy_mm_dd: '2000-02-29T00:00:00.000' }).date, '2000-02-29') //2000年為閏年(四百年閏)
    })

    it('D10 列級系統欄位不是ISO 8601 UTC者為null(不使整列不合格); 來源多出之鍵略過', function() {
        let r = rawToRow({ ...btc[0], ':created_at': 'yesterday', ':updated_at': 5, 'extra_field': 'x', ':id': 'row-1' })
        assert.strictEqual(r.createdAt, null)
        assert.strictEqual(r.updatedAt, null)
        assert.ok(!('extra_field' in r))
        let r2 = rawToRow({ ...btc[0], ':created_at': undefined })
        assert.strictEqual(r2.createdAt, null)
    })

    it('D15 列級系統欄位之日期與時分秒須真實存在(含閏年), 不存在者為null而不使整列不合格; 秒之小數至多9位; 合格者原樣回傳', function() {
        let stamp = (v) => {
            let r = rawToRow({ ...btc[0], ':created_at': v, ':updated_at': v })
            assert.ok(r !== null, v)
            assert.strictEqual(r.createdAt, r.updatedAt, v)
            return r.createdAt
        }
        let goods = [
            '2026-07-10T19:31:01Z',
            '2026-07-10T19:31:01.4Z',
            '2026-07-10T19:31:01.123456789Z',
            '2024-02-29T00:00:00.000Z',
            '2000-02-29T23:59:59Z',
            '2026-12-31T23:59:59.999Z',
        ]
        for (let v of goods) {
            assert.strictEqual(stamp(v), v)
        }
        let bads = [
            '2026-99-99T99:99:99Z',
            '2026-13-01T00:00:00Z',
            '2026-00-01T00:00:00Z',
            '2026-04-31T00:00:00.000Z',
            '2026-02-29T00:00:00Z', //2026年非閏年
            '2100-02-29T00:00:00Z', //百年不閏
            '2026-07-10T24:00:00Z',
            '2026-07-10T19:60:00Z',
            '2026-07-10T19:31:60.5Z',
            '2026-07-10T19:31:01.1234567890Z', //小數10位
            '2026-07-10T19:31:01.Z',
            '2026-07-10T19:31:01',
            '2026-07-10T19:31:01+00:00',
        ]
        for (let v of bads) {
            assert.strictEqual(stamp(v), null, v)
        }
    })

    it('D16 控制字元指U+0000~U+001F與U+007F: 含之者於文字欄使整列不合格、於市場名稱為無效; U+0080以後之字元照收並逐字保留', function() {
        for (let c of [0x00, 0x1f, 0x7f]) {
            let nm = `A - B${String.fromCharCode(c)}`
            assert.strictEqual(rawToRow({ ...btc[0], market_and_exchange_names: nm }), null, String(c))
            assert.throws(() => parseMarket(nm, true), /^Error: invalid market: /, String(c))
        }
        for (let c of [0x80, 0x9f]) {
            let nm = `A - B${String.fromCharCode(c)}`
            assert.strictEqual(rawToRow({ ...btc[0], market_and_exchange_names: nm }).market, nm, String(c))
            assert.deepStrictEqual(parseMarket(nm, true), { kind: 'name', name: nm }, String(c))
        }
    })

    it('D11 年單位之本體之往返: 真實列經pickRaw(只取SOURCE_KEYS、依其次序; 去除:id、:version與未知之鍵)與serRaws, parseBody解回之列與rawToRow(原列)逐值相同(含逗號之市場名稱、被遮蔽之欄); 同內容同位元組', function() {
        for (let [key, code, arr] of [['2026', '133741', btc], ['2025', '133LM1', nano], ['2026', '146022', meth]]) {
            let raws = arr.map(pickRaw)
            for (let [i, x] of raws.entries()) {
                assert.ok(Object.keys(x).every((k) => Object.prototype.hasOwnProperty.call(arr[i], k))) //只取來源有給之鍵(被遮蔽之欄不補鍵)
                assert.ok(Object.keys(x).every((k) => SOURCE_KEYS.includes(k)))
                assert.ok(!(':id' in x) && !(':version' in x))
                assert.deepStrictEqual(Object.keys(x), SOURCE_KEYS.filter((k) => k in x)) //鍵序依SOURCE_KEYS
            }
            let body = serRaws(raws)
            let p = parseBody(body, key, { kind: 'code', code })
            assert.ok(p !== null, code)
            assert.deepStrictEqual(p.rows, arr.map(rawToRow))
            assert.ok(serRaws(p.raws.map(pickRaw)).equals(body))
            assert.ok(serRaws(arr.map(pickRaw)).equals(body)) //同內容同位元組
        }
        assert.ok(':id' in btc[0] && ':version' in btc[0]) //夾具確含Socrata之其他系統欄位(pickRaw有作用)
        let p = parseBody(serRaws(nano.map(pickRaw)), '2025', { kind: 'name', name: 'Nano Bitcoin  - LMX LABS LLC' })
        assert.strictEqual(p, null) //依名稱者: 改名後之列與名稱不符即不合格
    })

    it('D12 本體不合格者為null: 非JSON、非陣列、空陣列、列不合格、未知之鍵、報告日不在該年、報告日倒退或重複、識別重複、代號不符、非正規之次序或鍵序', function() {
        let raws = btc.map(pickRaw)
        let ok = serRaws(raws)
        let sel = { kind: 'code', code: '133741' }
        assert.ok(parseBody(ok, '2026', sel) !== null)
        let sw = [...raws]
        let t = sw[0]
        sw[0] = sw[1]
        sw[1] = t
        let reKey = (x) => {
            let o = {}
            for (let k of Object.keys(x).reverse()) {
                o[k] = x[k]
            }
            return o
        }
        let bads = [
            Buffer.from('not json'),
            Buffer.from('{"a":1}'),
            Buffer.from('[]'),
            serRaws([...raws.slice(1), { ...raws[0], id: '' }]),
            serRaws([{ ...raws[0], extra_field: 'x' }, ...raws.slice(1)]),
            serRaws(raws), //以2025驗(報告日不在該年)
            serRaws(sw), //報告日倒退
            serRaws([raws[0], { ...raws[1], report_date_as_yyyy_mm_dd: raws[0].report_date_as_yyyy_mm_dd }]), //同一報告日兩列
            serRaws([raws[0], { ...raws[1], id: raws[0].id }]), //識別重複
            serRaws(raws.map((x) => ({ ...x, cftc_contract_market_code: '146021' }))), //代號不符
            Buffer.from(JSON.stringify(raws.map(reKey))), //鍵序非正規
            Buffer.from(JSON.stringify(raws, null, 1)), //空白非正規
            Buffer.from(`${SOH}${ok.toString('utf8')}`),
        ]
        for (let [i, b] of bads.entries()) {
            assert.strictEqual(parseBody(b, i === 5 ? '2025' : '2026', sel), null, `case ${i}`)
        }
    })

    it('D13 市場之指定: 6個英數字或加號為契約代碼(轉大寫); 含\' - \'者為市場名稱(只在允許時); 其餘拋錯, 訊息固定不帶輸入值', function() {
        assert.deepStrictEqual(parseMarket('133741', true), { kind: 'code', code: '133741' })
        assert.deepStrictEqual(parseMarket('133lm1', false), { kind: 'code', code: '133LM1' })
        assert.deepStrictEqual(parseMarket('12460+', true), { kind: 'code', code: '12460+' })
        assert.deepStrictEqual(parseMarket('BITCOIN - CHICAGO MERCANTILE EXCHANGE', true), { kind: 'name', name: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE' })
        assert.deepStrictEqual(parseMarket('MICRO ETHER  - CHICAGO MERCANTILE EXCHANGE', true), { kind: 'name', name: 'MICRO ETHER  - CHICAGO MERCANTILE EXCHANGE' })
        assert.throws(() => parseMarket('BITCOIN - CHICAGO MERCANTILE EXCHANGE', false), /^Error: invalid code: must be a 6-character CFTC contract market code$/)
        for (let bad of [undefined, null, 5, '', '  ', '13374', '1337411', '133 41', 'BTC', 'BITCOIN', `A - ${'x'.repeat(200)}`, 'A - B\nC']) {
            assert.throws(() => parseMarket(bad, true), /^Error: invalid market: must be a 6-character CFTC contract market code or a market_and_exchange_names$/, String(bad))
        }
        assert.throws(() => parseMarket('SECRET-X', false), (err) => !err.message.includes('SECRET'))
    })

    it('D14 代號之資料夾名: \'+\'換為\'_\'(一對一; 代號不含\'_\'), 其餘不變', function() {
        assert.strictEqual(folderOfCode('12460+'), '12460_')
        assert.strictEqual(folderOfCode('133741'), '133741')
        assert.strictEqual(folderOfCode('13874+'), '13874_')
        assert.notStrictEqual(folderOfCode('12460+'), folderOfCode('124600'))
    })

})

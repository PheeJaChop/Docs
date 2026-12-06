# Taxonomy v0.2 — ประเภทข่าว

> สถานะ: v0.2 · อัปเดต 2026-12-06 · ต่อยอดจาก taxonomy ver0.1 ใน Figma (16 หมวด)
> ใช้ใน prompt ของ LLM — ดู [spec.md §3](spec.md)

## สิ่งที่เปลี่ยนจาก v0.1

1. **เพิ่มกลุ่ม `crypto_native` 4 หมวด** — analysis ver0.1 พบว่าคริปโตขยับแรงที่สุดจากเรื่องในวงการตัวเอง ซึ่ง v0.1 ไม่มีที่ลง
2. **เพิ่มฟิลด์ `direction`** — ข่าวเรื่องเดียวกันแต่ทิศต่างกันให้ผลตรงข้ามกัน ถ้าไม่แยกจะหักล้างกันหมด
3. **เพิ่มฟิลด์ `surprise`** — สำหรับข่าวตัวเลขเศรษฐกิจ เทียบกับค่าที่ตลาดคาด

รวม **20 หมวด** ใน **8 กลุ่มใหญ่**

## หมวดข่าว

| กลุ่มใหญ่ | หมวด (`category`) | ความหมาย / ตัวอย่าง |
|---|---|---|
| **macro_data** ตัวเลขเศรษฐกิจ | `inflation_data` | เงินเฟ้อและราคา เช่น CPI, PCE, PPI |
| | `labor_data` | ตลาดแรงงาน เช่น NFP, JOLTS, ขอรับสวัสดิการว่างงาน |
| | `growth_data` | การเติบโต เช่น GDP, ยอดค้าปลีก, ISM, ความเชื่อมั่นผู้บริโภค |
| **policy** นโยบาย | `monetary_policy` | ธนาคารกลาง เช่น FOMC, dot plot, สุนทรพจน์ประธาน Fed |
| | `fiscal_policy` | งบประมาณ หนี้ ภาษี การออกพันธบัตร |
| | `trade_policy` | ภาษีนำเข้า ข้อตกลงการค้า การควบคุมส่งออก |
| | `regulation_legal` | กฎระเบียบ คดีความ การผูกขาด (รวมกฎหมายคริปโต เช่น SEC) |
| **politics_geo** การเมืองและภูมิรัฐศาสตร์ | `politics_elections` | เลือกตั้งและการเมืองที่กระทบนโยบาย |
| | `geopolitical_conflict` | สงคราม ความขัดแย้ง การคว่ำบาตร |
| **shock** ช็อก | `financial_stress` | วิกฤตการเงิน สภาพคล่อง สินเชื่อ (เช่น SVB) |
| | `commodities` | น้ำมัน พลังงาน ทอง โภคภัณฑ์ |
| | `health_disaster` | โรคระบาด วัคซีน ภัยพิบัติ |
| **corporate** บริษัท | `corporate_megacap` | บริษัทที่มีน้ำหนักสูงในดัชนี |
| **crypto_native** วงการคริปโต 🆕 | `exchange_lender_failure` | กระดานเทรด / ผู้ปล่อยกู้ล่ม เช่น FTX, Celsius |
| | `stablecoin_depeg` | stablecoin หลุดจาก $1 เช่น Terra/UST, USDC (มี.ค. 2023) |
| | `network_upgrade` | อัปเกรดเครือข่าย / halving เช่น The Merge, Pectra |
| | `etf_institutional_flow` | เงินเข้าออก ETF, บริษัทใหญ่ซื้อขาย BTC เช่น Spot BTC ETF, Strategy |
| **residual** อื่น ๆ | `other_market_relevant` | กระทบตลาดแต่ไม่เข้าหมวดข้างบน |
| **junk** ไม่ใช่เหตุการณ์ | `price_commentary` | ข่าวบรรยายราคาหรือสรุปตลาด |
| | `promotional_irrelevant` | โฆษณา แนะนำหุ้น หรือข่าวที่ไม่เกี่ยวกับตลาดสหรัฐ/คริปโต |

> **กฎแบ่งเขต**: ข่าว SEC ฟ้องกระดานเทรด → `regulation_legal` · กระดานเทรดล้มละลาย → `exchange_lender_failure` · ข่าวราคา BTC ทะลุ $100k โดยไม่มีสาเหตุ → `price_commentary`

## ฟิลด์ทิศทาง (`direction`)

| หมวด | ค่าที่ใช้ | ความหมาย |
|---|---|---|
| `monetary_policy` | `hawkish` / `dovish` / `neutral` | เข้มงวด (ขึ้นดอกเบี้ย/คงสูง) vs ผ่อนคลาย |
| `inflation_data` | `positive` / `negative` / `neutral` | **ระวัง**: เงินเฟ้อสูง = `negative` ต่อตลาด (ไม่ใช่ต่อตัวเลข) |
| หมวดอื่นทั้งหมด | `positive` / `negative` / `neutral` | ผลต่อความเสี่ยงของตลาดโดยรวม (risk-on / risk-off) |

## ฟิลด์ความต่างจากที่คาด (`surprise`)

เฉพาะ `inflation_data`, `labor_data`, `growth_data`, `monetary_policy`

| ค่า | ความหมาย |
|---|---|
| `above` | ตัวเลขจริงสูงกว่าค่าที่ตลาดคาด |
| `below` | ต่ำกว่าค่าที่ตลาดคาด |
| `inline` | ตามคาด |
| `null` | ไม่มีค่าคาด / ไม่ใช่ข่าวตัวเลข |

> ถ้ามีค่า consensus จากปฏิทินเศรษฐกิจ ให้คำนวณ `surprise` จากตัวเลขโดยตรง ไม่ต้องให้ LLM เดา

## ตัวอย่าง

| หัวข่าว | category | direction | surprise |
|---|---|---|---|
| "CPI rises 0.6% in May, above 0.4% forecast" | `inflation_data` | `negative` | `above` |
| "Fed signals one cut this year instead of three" | `monetary_policy` | `hawkish` | `above` |
| "FTX files for bankruptcy" | `exchange_lender_failure` | `negative` | `null` |
| "US announces 25% tariffs on Canada, Mexico" | `trade_policy` | `negative` | `null` |
| "Spot bitcoin ETFs see record $1B inflow" | `etf_institutional_flow` | `positive` | `null` |
| "Bitcoin slips 3% as traders take profit" | `price_commentary` | `neutral` | `null` |

## ประวัติเวอร์ชัน

| เวอร์ชัน | วันที่ | เปลี่ยน |
|---|---|---|
| v0.1 | — | 16 หมวด (Figma) |
| v0.2 | 2026-12-06 | + crypto_native 4 หมวด, + direction, + surprise |

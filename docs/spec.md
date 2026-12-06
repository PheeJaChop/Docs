# Design Spec — News-as-Lead Cross-Asset Study

> สถานะ: ร่าง v0.1 · อัปเดต 2026-12-06
> อ่าน [intent.md](intent.md) ก่อน · ประเภทข่าวอยู่ใน [taxonomy.md](taxonomy.md) · วิธีวัด spillover รอตัดสินใจใน [verifymore.md](verifymore.md)

## 1. ภาพรวม Pipeline

```
News ──► [A] Filter + LLM label ──► [B] Event clustering ──┐
              ▲ taxonomy v0.2                              │
                                                           ▼
Prices ─► [C] Align + log return ──────────────► [D] Event study → lag
                │                                          ▲
                ├──► [E] Spillover (method TBD) ───────────┤
                │                                          │
                └──► [F] Regime split ─────────────────────┘
                                                           │
                                                           ▼
                                   [G] Placebo + Robustness ──► Results / Dashboard
```

| ขั้น | ทำอะไร |
|---|---|
| A | กรองข่าวขยะ แล้วให้ LLM ติดป้ายประเภท + ทิศ |
| B | รวมข่าวเรื่องเดียวกันเป็น "เหตุการณ์" |
| C | จัดเวลาราคาทุก asset ให้อยู่บนปฏิทินเดียวกัน คำนวณ log return |
| D | วัดการตอบสนองและ lag ต่อ (ประเภท × ทิศ × asset × regime) |
| E | วัดการส่งผลข้าม asset (วิธีรอเลือก) |
| F | แบ่งช่วงเวลาตาม regime |
| G | ตรวจด้วย stablecoin placebo และ robustness |

ตรงกับ pipeline ใน Figma: Event Detection & Classification → Relationship Graph Construction → Cross-Asset Spillover Verification → Lag Estimation

## 2. ข้อมูล

### 2.1 สินทรัพย์

| กลุ่ม | Ticker | เฟส | เริ่มข้อมูล | แหล่ง (เสนอ) |
|---|---|---|---|---|
| หุ้น | SPY | 1 | 2018-01 | Yahoo Finance (adjusted close) |
| หุ้น | QQQ | 3 | 2018-01 | Yahoo Finance |
| ทอง | GLD | 1 | 2018-01 | Yahoo Finance |
| พันธบัตร | IEF (7–10Y Treasury) | 1 | 2018-01 | Yahoo Finance |
| คริปโต Tier 1 | BTC, ETH, XRP | 1 | 2018-01 | Binance / CoinGecko (รายชั่วโมง) |
| คริปโต Tier 2 | SOL, ADA, AVAX, DOT, BNB | 2 | 2020-07 | Binance / CoinGecko (รายชั่วโมง) |
| Stablecoin (control) | USDT, USDC | 2 | 2020-07 | Binance / CoinGecko (รายชั่วโมง) |

> ช่วง Tier 2 เริ่ม 2020-07 เพราะ SOL / AVAX / DOT เริ่มมีราคาซื้อขายช่วงกลางปี 2020

### 2.2 การจัดเวลา (สำคัญ)

- **ราคาปิดหลัก** = 16:00 America/New_York ของวันทำการตลาดสหรัฐ (NYSE calendar)
- **คริปโต**: ใช้ราคารายชั่วโมง ตัด "ราคาปิด" ที่ 16:00 New York (รองรับ DST)
  - วันหยุดสุดสัปดาห์/วันหยุดตลาด: ผลตอบแทนคริปโตสะสมเข้าวันทำการถัดไป (ศุกร์ 16:00 → จันทร์ 16:00) ให้ทุก asset อยู่บนปฏิทินเดียวกัน
  - **Robustness**: ใช้ราคาปิด 00:00 UTC รายวันแทน แล้วเทียบผล
- **ผลตอบแทน**: log return `r_t = ln(P_t / P_{t-1})`

### 2.3 แหล่งข่าว

| แหล่ง | ใช้กับ | เวลาเผยแพร่ | หมายเหตุ |
|---|---|---|---|
| **ปฏิทินเศรษฐกิจ** (FOMC, CPI, PPI, PCE, NFP, GDP, ISM, ยอดค้าปลีก) | ข่าวตามรอบ | แน่นอน (เช่น CPI 08:30 ET) | แก้ปัญหา "ไม่มีเวลาเผยแพร่" สำหรับข่าวสำคัญ; ต้องมีค่าที่ตลาดคาด (consensus) เพื่อคำนวณ `surprise` |
| **GDELT** | มหภาค นโยบาย ภูมิรัฐศาสตร์ ภัยพิบัติ | มี timestamp | ข่าวเยอะมาก ต้องกรองหนัก |
| **ข่าวคริปโต** (CryptoPanic / dataset Kaggle) | crypto_native | ส่วนใหญ่มี timestamp | ต้องตรวจความครอบคลุมช่วง 2018–2020 |

กฎตัดวัน: ข่าวที่เผยแพร่ **หลัง 16:00 ET** หรือวันหยุด → นับเป็นวันทำการถัดไป · ข่าวที่ไม่มีเวลา → ใช้วันที่ตามที่ระบุ และติดธง `time_known = false`

## 3. [A] กรองข่าว + ติดป้ายด้วย LLM

1. **กรองขั้นต้น** (ถูก): ตัดซ้ำ, ตัดภาษาอื่น, ตัดหัวข่าวที่เข้ารูปแบบ junk ชัดเจน (เช่น "Top 5 stocks to buy")
2. **LLM ติดป้าย** ตาม [taxonomy.md](taxonomy.md)
   - โมเดลหลัก: **Gemini** · โมเดลที่สอง: **Claude** (รันทุกข่าวเพื่อวัดความตรงกัน)
   - Input: หัวข่าว + เนื้อข่าว/สรุป **เท่านั้น** — ไม่ส่งวันที่ ไม่ส่งราคา (กัน look-ahead)
   - Prompt สั่งชัดว่าให้ตัดสินจากเนื้อข่าวเท่านั้น ห้ามใช้ความรู้ว่าราคาขยับอย่างไรหลังจากนั้น
   - Temperature 0, output เป็น JSON ตาม schema ด้านล่าง; เก็บ prompt version ทุกครั้ง

```json
{
  "news_id": "string",
  "group": "macro_data | policy | politics_geo | shock | corporate | crypto_native | residual | junk",
  "category": "inflation_data | ... (20 หมวด)",
  "direction": "positive | negative | neutral | hawkish | dovish",
  "surprise": "above | below | inline | null",
  "assets_mentioned": ["BTC", "..."],
  "confidence": 0.0,
  "rationale": "สั้น ≤ 30 คำ"
}
```

## 4. ชุดเฉลยและการประเมินการติดป้าย

- **ชุดเฉลย 100 ข่าว** ติดป้ายด้วยมือ สุ่มแบบ stratified ให้ทุกกลุ่มใหญ่มีตัวอย่าง
  - **Dev 40** — ใช้ปรับ prompt ได้ไม่จำกัด
  - **Test 60** — ใช้ครั้งเดียวกับ prompt สุดท้าย ห้ามนำกลับไปปรับ
- ตัวชี้วัด:
  - **macro-F1 ระดับ 8 กลุ่มใหญ่** (เป้า ≥ 0.75)
  - **accuracy ของ `direction`** แยกต่างหาก
  - **ความตรงกันระหว่าง Gemini กับ Claude** (Cohen's κ) บนข่าวทั้งหมด
- ข้อจำกัดที่ต้องระบุ: ความแม่นรายหมวดย่อย (20 หมวด) วัดไม่ได้จริงด้วยชุดขนาดนี้

## 5. [B] รวมกลุ่มเป็นเหตุการณ์

1. Embedding หัวข่าว + สรุป
2. จัดกลุ่มข่าวเรื่องเดียวกันภายในหน้าต่างเวลาสั้น (เช่น ±3 วัน) และหมวดเดียวกัน
3. แยก **ข่าวแรก** vs **ข่าวติดตามผล** — วันเหตุการณ์ = วันของข่าวแรก
4. **เหตุการณ์** = (story_id, event_date, category, direction, surprise, time_known)

ข่าวตามปฏิทินเศรษฐกิจถือเป็นเหตุการณ์ได้ทันที (1 ประกาศ = 1 เหตุการณ์)

## 6. [D] Event Study และการวัด Lag

### 6.1 Abnormal return

- **Mean-adjusted**: `AR_{i,t} = r_{i,t} − μ_i` โดย `μ_i` = ค่าเฉลี่ย log return 60 วันทำการ ก่อนหน้าต่างเหตุการณ์ (เว้นช่วง [-10, -2])
  - เหตุผล: คริปโต ทอง พันธบัตร ไม่มีตัวเทียบตลาดแบบที่หุ้นมี SPY
- **หน้าต่างเหตุการณ์**: [-1, +5] วันทำการ (−1 จับข่าวรั่ว)
- **CAR** สะสมจากวัน −1 หรือวัน 0 (รายงานทั้งสองแบบ)
- ถ้าทิศของข่าวเป็นลบ ให้กลับเครื่องหมาย AR ก่อนเฉลี่ยข้ามเหตุการณ์ **เฉพาะ** ในการวัด "ความเร็ว" (ผลทิศทางรายงานแยก)

### 6.2 ตัวชี้วัด lag

| ตัวชี้วัด | นิยาม | ตอบคำถาม |
|---|---|---|
| **day0_share** | `AR_0 / CAR(0,+5)` | วันแรกขยับไปแล้วกี่ % |
| **half_life_day** | วันแรกที่ `CAR(0,k) ≥ 0.5 × CAR(0,+5)` | ใช้กี่วันจนตอบสนองครึ่งหนึ่ง |
| **peak_day** | วันที่ \|AR\| สูงสุดในหน้าต่าง | เสริม |

**ระดับความเร็ว** (ตรงกับตารางใน Figma):

| ระดับ | half_life_day |
|---|---|
| เร็ว | 0 |
| ปานกลาง | +1 |
| ช้า | +2 ถึง +3 |
| ช้ามาก | +4 ถึง +5 |

### 6.3 นัยสำคัญ

- เฉลี่ยข้ามเหตุการณ์ใน cell (category × direction × asset × regime); รายงาน n ทุก cell
- Cell ที่ n < 10 → แสดงแต่ติดธง "ข้อมูลน้อย"
- ช่วงความเชื่อมั่นด้วย bootstrap (resample เหตุการณ์, 2,000 รอบ)
- เหตุการณ์หลายประเภทวันเดียวกัน (overlap): ผลหลักเก็บไว้ทั้งหมด; robustness ตัดเหตุการณ์ที่มีเหตุการณ์กลุ่มอื่นใน [-1,+5]

## 7. [F] Regime

ใช้กติกา (อธิบายง่าย ป้องกันได้ตอนสอบ) — โครงร่างเริ่มต้น ต้องตรวจวันที่อีกครั้ง:

| Regime | ช่วง (โดยประมาณ) |
|---|---|
| Fed ขึ้นดอกเบี้ย (รอบ 1) | 2018-01 – 2019-06 |
| Fed ลดดอกเบี้ย | 2019-07 – 2020-02 |
| ดอกเบี้ยศูนย์ / QE | 2020-03 – 2022-02 |
| Fed ขึ้นดอกเบี้ยเร็ว | 2022-03 – 2023-07 |
| คงดอกเบี้ยสูง | 2023-08 – 2024-08 |
| Fed เริ่มลดดอกเบี้ย | 2024-09 – 2024-12 |

ธงวิกฤตซ้อนทับ (overlay): COVID (2020-02 – 2020-04), Terra (2022-05), FTX (2022-11), SVB (2023-03)

**ตรวจซ้ำ**: เทียบกับจุดเปลี่ยนที่ข้อมูลบอก (เช่น จาก total connectedness ใน §8) ว่าตรงกับกติกาหรือไม่

## 8. [E] Spillover ข้ามสินทรัพย์

> ⚠️ **รอตัดสินใจ** — ตัวเลือก (Granger / Rolling Diebold–Yilmaz / DCC-GARCH / TVP-VAR) อยู่ใน [verifymore.md](verifymore.md)

สิ่งที่ต้องได้ไม่ว่าเลือกวิธีไหน:

- ภาพรวม: correlation ของ log return (กราฟความเชื่อมโยงเบื้องต้น — ไม่มีทิศ)
- **ทิศทาง** source → target ต่อคู่สินทรัพย์
- **เปลี่ยนตามเวลา** → แยกตาม regime ได้
- เชื่อมกับ event study: ดูว่า spillover เปลี่ยนรอบเหตุการณ์ประเภทไหน

## 9. [G] Placebo และ Robustness

### 9.1 Stablecoin placebo

- USDT, USDC ควรมี CAR ≈ 0 สำหรับทุกหมวด **ยกเว้น** `stablecoin_depeg`
- ถ้าพบ "ผล" ที่มีนัยสำคัญใน stablecoin → สัญญาณว่าวิธีวัดมี noise หรือ bias ต้องตรวจก่อนสรุปผล

### 9.2 Robustness

| # | เปลี่ยนอะไร |
|---|---|
| R1 | ราคาปิดคริปโต 00:00 UTC แทน 16:00 ET |
| R2 | หน้าต่างประมาณค่า μ เป็น 120 วัน |
| R3 | CAR นับจากวัน −1 vs วัน 0 |
| R4 | ใช้ป้ายจาก Claude แทน Gemini |
| R5 | ตัดเหตุการณ์ที่ overlap |
| R6 | ใช้เฉพาะเหตุการณ์ `time_known = true` |
| R7 | ตัดค่าสุดโต่ง (winsorize AR ที่ 1% / 99%) |

## 10. โครงสร้างข้อมูลและโค้ด (เสนอ)

```
data/
  raw/          # ข่าว + ราคาดิบ (ไม่ commit ไฟล์ใหญ่)
  interim/      # ข่าวที่ติดป้าย, เหตุการณ์
  processed/    # returns, AR/CAR, lag tables (parquet)
gold/           # ชุดเฉลย 100 ข่าว (dev.jsonl, test.jsonl)
prompts/        # prompt ทุกเวอร์ชัน
src/
  ingest/  label/  events/  study/  spillover/  regime/
notebooks/
docs/           # เอกสารนี้
viewer/         # เว็บอ่าน/แก้ .md
```

- ภาษา: Python (pandas, statsmodels); spillover อาจใช้ R ถ้าเลือก TVP-VAR
- Secret (API key LLM) อยู่ใน `.env` เท่านั้น — ดู skill `security`

## 11. แนวคิด Dashboard (อนาคต — ยังไม่ทำ)

- **Explorer**: เลือก category + direction + asset (+ regime) → กราฟ CAR วัน −1…+5, day0_share, half_life_day, n, ช่วงความเชื่อมั่น
- **Timeline**: เหตุการณ์สำคัญบนกราฟราคาหลาย asset
- **Spillover**: กราฟเครือข่าย source → target ตามช่วงเวลา
- **(Stretch) ฟีดข่าวใหม่**: ป้ายอัตโนมัติ + "ในอดีตข่าวแบบนี้ทำให้อะไรขยับ"
- ทุกหน้ามีข้อความ "ข้อมูลเพื่อการศึกษา ไม่ใช่คำแนะนำการลงทุน" — ดู skill `ux` และ `brand`

## 12. คำถามที่ยังเปิด

- [ ] เลือกวิธี spillover ([verifymore.md](verifymore.md))
- [ ] ตรวจความครอบคลุมของแหล่งข่าวคริปโตช่วง 2018–2020
- [ ] แหล่งค่า consensus สำหรับคำนวณ `surprise`
- [ ] ยืนยันวันที่ regime จากประกาศ FOMC จริง

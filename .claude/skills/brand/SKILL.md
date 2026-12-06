---
name: brand
description: Visual identity for this project — color tokens (incl. per-asset-class colors), typography, tone of voice, light/dark mode. Use whenever building or restyling any UI (docs viewer, future dashboard), charts, slides or figures for this project.
---

# Brand — News-as-Lead

ยังไม่มีชื่อโปรเจกต์ — **ห้ามตั้งชื่อหรือทำโลโก้เอง** ใช้คำอธิบาย "News-as-Lead" หรือ "Docs" ไปก่อน

## บุคลิก

งานวิจัย · เรียบ · อ่านง่าย · น่าเชื่อถือ — ไม่ใช่แอปเทรด ไม่หวือหวา ไม่ใช้ภาษาขายของ

- ✅ "ข้อมูลย้อนหลังชี้ว่า…", "ค่าเฉลี่ยจาก n = 42 เหตุการณ์"
- ❌ "โอกาสทำกำไร!", "ซื้อเลย", ไอคอนจรวด 🚀, สีเขียว-แดงเต็มจอแบบกระดานเทรด

## Typography

| ใช้กับ | ฟอนต์ | หมายเหตุ |
|---|---|---|
| ข้อความทั้งหมด (ไทย + อังกฤษ) | **IBM Plex Sans Thai** | น้ำหนัก 400 / 500 / 600 |
| ตัวเลข ตาราง โค้ด ticker | **IBM Plex Mono** | ใช้ `font-variant-numeric: tabular-nums` |

- โหลดจาก Google Fonts เท่านั้น (ดู skill `security` เรื่อง CSP)
- ขนาดเนื้อหาหลัก 16px, line-height 1.7 (ภาษาไทยต้องการระยะบรรทัดมากกว่าอังกฤษ)
- ความกว้างบรรทัดเนื้อหาไม่เกิน ~75 ตัวอักษร (`max-width: 75ch`)

## Color tokens

ประกาศเป็น CSS custom properties บน `:root` และกำหนดใหม่สำหรับ dark mode ห้าม hard-code สีในคอมโพเนนต์

### พื้นฐาน UI

| Token | Light | Dark | ใช้กับ |
|---|---|---|---|
| `--bg` | `#FAFAF9` | `#0F1115` | พื้นหลังหน้า |
| `--surface` | `#FFFFFF` | `#171A21` | การ์ด แผง |
| `--surface-2` | `#F2F2EF` | `#1F232C` | sidebar โค้ดบล็อก |
| `--border` | `#E4E4E0` | `#2A2F3A` | เส้นขอบ |
| `--text` | `#1C1D21` | `#E7E8EC` | ข้อความหลัก |
| `--text-muted` | `#62646B` | `#9A9DA6` | ข้อความรอง |
| `--accent` | `#3B5BDB` | `#7C93F0` | ลิงก์ ปุ่มหลัก focus ring |

### สีกลุ่มสินทรัพย์ (ใช้ซ้ำทุกกราฟ — ห้ามสลับ)

| กลุ่ม | Token | Light | Dark | Asset |
|---|---|---|---|---|
| หุ้น | `--asset-equity` | `#2563EB` | `#60A5FA` | SPY, QQQ |
| ทอง | `--asset-gold` | `#B7791F` | `#F6C453` | GLD |
| พันธบัตร | `--asset-bond` | `#15803D` | `#4ADE80` | IEF |
| คริปโต | `--asset-crypto` | `#7C3AED` | `#A78BFA` | BTC, ETH, XRP, Tier 2 |
| Stablecoin | `--asset-stable` | `#6B7280` | `#9CA3AF` | USDT, USDC |

- หลาย asset ในกลุ่มเดียวกัน (เช่น BTC/ETH/XRP): ใช้สีกลุ่มเดียวกันแต่ต่าง **รูปแบบเส้น** (ทึบ/ประ/จุด) หรือความเข้ม และ **ติดป้ายชื่อที่ปลายเส้น** แทน legend

### สีทิศทาง

| Token | Light | Dark |
|---|---|---|
| `--up` | `#0F766E` | `#2DD4BF` |
| `--down` | `#B91C1C` | `#F87171` |

- **ห้ามสื่อทิศด้วยสีอย่างเดียว** — ต้องมีเครื่องหมาย `+` / `−` หรือ ▲ / ▼ ด้วยเสมอ (คนตาบอดสีแดง-เขียว)

## Light / Dark mode

- ตาม `prefers-color-scheme` เป็นค่าเริ่มต้น และมีปุ่มสลับ (จำค่าใน `localStorage` แบบ try/catch)
- ตรวจ contrast ข้อความ ≥ 4.5:1 ทั้งสองโหมด

## ภาษา

- ภาษาไทยเป็นหลัก ศัพท์เทคนิคใช้อังกฤษ (lag, spillover, regime, event study)
- ticker เขียนตัวพิมพ์ใหญ่เสมอ (BTC ไม่ใช่ btc / Bitcoin ในตาราง)
- ตัวเลข: % ใส่ทศนิยม 1–2 ตำแหน่ง, วันซื้อขายเขียน "วัน 0", "+1", "+2"

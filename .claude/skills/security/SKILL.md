---
name: security
description: Security rules for this project — secrets/.env handling, the single-user login of the docs viewer, file-path safety, git command execution, HTTP headers/CSP, VPS deployment, and LLM API key + data hygiene for the research pipeline. Use whenever writing or reviewing server code, deployment config, scripts that call external APIs, or anything touching credentials.
---

# Security — News-as-Lead

## 1. Secrets และ `.env`

- Secret ทุกอย่าง (รหัสผ่าน, session secret, API key ของ Gemini / Claude / แหล่งข่าว) อยู่ใน `.env` **เท่านั้น**
- `.env` อยู่ใน `.gitignore` เสมอ — commit ได้แค่ `.env.example` ที่มีชื่อตัวแปรแต่ไม่มีค่าจริง
- ห้ามฝัง secret ในโค้ด, notebook, prompt file, log, ข้อความ commit หรือ URL query string
- ห้าม print / log ค่า secret (แม้ตอน debug) — log ได้แค่ว่า "ตั้งค่าแล้ว / ยังไม่ตั้ง"
- ถ้า secret หลุดเข้า git: ถือว่ารั่วแล้ว → **เปลี่ยนค่าใหม่ทันที** (ลบ commit อย่างเดียวไม่พอ)

## 2. Docs viewer — login ผู้ใช้เดียว

ตัดสินใจแล้ว: **ต้อง login ก่อนทำอะไรทั้งหมด (อ่านด้วย)** ใช้ user/pass เดียวจาก `.env`

| ตัวแปร | ค่า |
|---|---|
| `VIEWER_USER` | ชื่อผู้ใช้ |
| `VIEWER_PASS_HASH` | hash แบบ scrypt (`scrypt:<salt>:<hash>` — ใช้ `:` ไม่ใช้ `$` เพราะ Docker Compose ตีความ `$` ใน env_file) สร้างด้วย `node hash-password.js` — **ห้ามเก็บรหัสผ่านตรง ๆ** |
| `SESSION_SECRET` | สุ่ม ≥ 32 ไบต์ ใช้เซ็น cookie |

กติกา:
- เทียบรหัสผ่านด้วย `crypto.timingSafeEqual` (กัน timing attack) และเทียบ username แบบ constant-time ด้วย
- Session cookie: `HttpOnly`, `SameSite=Strict`, `Secure` (เมื่ออยู่หลัง HTTPS), `Path=/`, หมดอายุ (ค่าเริ่ม 7 วัน), เซ็นด้วย HMAC-SHA256
- จำกัดการลอง login: ≥ 5 ครั้งผิดใน 15 นาทีต่อ IP → ล็อก 15 นาที
- ข้อความผิดพลาดตอน login เหมือนกันเสมอ ("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง") ไม่บอกว่าผิดช่องไหน
- ทุก API ยกเว้น `/login` ต้องตรวจ session → ไม่ผ่าน = `401`
- **CSRF**: request ที่เปลี่ยนข้อมูล (POST/PUT) ต้องมี header `X-Requested-With: docs-viewer` และ `Origin` ตรงกับ host (ร่วมกับ `SameSite=Strict`)

### 2.1 MCP endpoint — ลิงก์ลับสำหรับ agent

ตัดสินใจแล้ว: agent เข้าผ่าน **capability URL** `https://<host>/mcp/<MCP_TOKEN>` — ไม่มี login, token ในลิงก์คือสิทธิ์ทั้งหมด

- `MCP_TOKEN` สุ่ม ≥ 32 ตัว (`A-Z a-z 0-9 _ -`) จาก `hash-password.js`; ไม่ตั้ง = ปิด MCP
- ถือลิงก์เป็น **secret** เหมือนรหัสผ่าน: ห้ามแปะในเอกสาร, issue, แชทสาธารณะ, screenshot หรือ commit
- ลิงก์หลุด → เปลี่ยน `MCP_TOKEN` แล้ว restart (ลิงก์เก่าตายทันที) และตรวจ `git log --author=mcp-agent`
- token ผิด → ตอบ `404` เหมือน MCP ปิด (ไม่บอกว่ามี endpoint) และนับเข้า rate limit เดียวกับ login
- เทียบ token แบบ constant-time; ห้าม log URL เต็มของ request (Caddy ไม่เปิด access log เป็นค่าเริ่ม — ถ้าเปิด ต้องตัด path ออก)
- สิทธิ์ agent: อ่าน/แก้/สร้างใน `docs/` เท่านั้น ผ่าน store ตัวเดียวกับเว็บ (กติกา path §3 ใช้เหมือนกัน) — **ไม่มี tool ลบไฟล์**
- ทุกการเขียนต้องส่ง `sha` จากการอ่านล่าสุด (กันเขียนทับงานคนอื่น) และ commit ในชื่อ `mcp-agent` แยกจาก `docs-viewer`
- เนื้อหาไฟล์ถูกเขียนโดยคนอื่น → instructions ของ MCP server บอก agent ว่าเป็นข้อมูล ไม่ใช่คำสั่ง (กัน prompt injection)
- ชื่อ env ของ git (`GIT_AUTHOR_*`, `GIT_COMMITTER_*`) ถูกล้างก่อนรัน git แล้วตั้งต่อ commit — อย่าพึ่ง `-c user.name` อย่างเดียว เพราะ env ชนะ

## 3. ความปลอดภัยของ path ไฟล์

viewer อ่าน/เขียนไฟล์จาก path ที่ผู้ใช้ส่งมา — จุดเสี่ยงอันดับ 1

- รับเฉพาะ path แบบ relative ที่อยู่ใต้ root ที่อนุญาต: **อ่าน/แก้** `docs/**` (และ `.claude/skills/**` เฉพาะเมื่อ `SHOW_SKILLS=true` — ค่าเริ่มซ่อน และซ่อนที่ฝั่ง server ไม่ใช่แค่ใน UI) · **สร้างใหม่** เฉพาะ `docs/**`
- นามสกุลต้องเป็น `.md` เท่านั้น
- resolve path แล้วตรวจว่ายังอยู่ใต้ root (`path.resolve` + `startsWith(root + sep)`) และตรวจ `realpath` ซ้ำเพื่อกัน symlink พาออกนอก root
- ปฏิเสธ `..`, path ขึ้นต้นด้วย `/` หรือ drive letter, null byte, ชื่อไฟล์ซ่อน (`.` นำหน้า) ในส่วนที่ผู้ใช้สร้าง
- ชื่อไฟล์ใหม่: `^[A-Za-z0-9ก-๙._\- /]+\.md$` และห้ามเขียนทับไฟล์ที่มีอยู่ตอน "สร้างใหม่"
- จำกัดขนาดไฟล์ที่บันทึก (ค่าเริ่ม 1 MB) และขนาด request body

## 4. การรัน git

- ใช้ `execFile('git', [args...])` เสมอ — **ห้ามใช้ shell / `exec` / ต่อ string เป็นคำสั่ง**
- ใส่ `--` ก่อน path ทุกครั้ง (`git add -- <path>`) กัน path ที่ขึ้นต้นด้วย `-` ถูกตีความเป็น option
- ข้อความ commit สร้างจาก template ฝั่ง server (`docs: edit <path> via viewer`) ไม่รับข้อความ commit อิสระจาก client
- viewer **ไม่ push** ขึ้น remote — การ push ทำด้วยมือบน VPS
- ตั้ง author ผ่าน `-c user.name=… -c user.email=…` ไม่แตะ global config ของเครื่อง

## 5. HTTP headers และฝั่ง browser

- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`
- markdown ที่ render ต้องผ่าน **DOMPurify** ก่อนใส่ DOM เสมอ (ไฟล์ .md อาจมี HTML/สคริปต์แฝง)
- library ฝั่ง client (marked, DOMPurify) **เสิร์ฟจาก server เอง** (จาก `node_modules`) ไม่โหลดจาก CDN — CSP จึงเป็น `script-src 'self'` ได้
- ไม่ใช้ `innerHTML` กับข้อมูลที่ไม่ผ่าน sanitize; ข้อความธรรมดาใช้ `textContent`

## 6. Deploy บน VPS

- รันใน Docker เป็น user ที่ไม่ใช่ root, bind เฉพาะ `127.0.0.1:<port>` แล้วให้ reverse proxy (Caddy) ทำ HTTPS ด้านหน้า
- เปิด firewall เฉพาะ 22 / 80 / 443
- ตั้ง `COOKIE_SECURE=true` เมื่ออยู่หลัง HTTPS
- mount เฉพาะโฟลเดอร์ repo เอกสาร เข้า container — ไม่ mount home ทั้งหมด
- backup: repo เป็น git อยู่แล้ว ให้ push ไป remote เป็นระยะ

## 7. Research pipeline

- API key ของ LLM / แหล่งข่าว อยู่ใน `.env`, ตั้ง budget/usage limit ที่ฝั่งผู้ให้บริการ
- ไม่ส่งข้อมูลส่วนบุคคลไปให้ LLM — ส่งเฉพาะหัวข่าว + เนื้อข่าว
- เคารพ license / ToS ของ dataset และ API (อย่า scrape เกินที่อนุญาต) และบันทึกแหล่งที่มาไว้ในเอกสาร
- ไฟล์ข้อมูลดิบขนาดใหญ่ไม่ commit — เก็บนอก git และบันทึกวิธีดึงซ้ำ

## Checklist ก่อน merge / deploy

- [ ] ไม่มี secret ใน diff (`git diff | grep -iE "key|secret|password|token"`)
- [ ] `.env.example` อัปเดตตามตัวแปรใหม่
- [ ] endpoint ใหม่ตรวจ session แล้ว
- [ ] path ที่รับจาก client ผ่านฟังก์ชันตรวจ path
- [ ] ไม่มี `exec` / shell string
- [ ] markdown/HTML จากผู้ใช้ผ่าน DOMPurify

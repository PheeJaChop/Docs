# Docs Viewer

เว็บสำหรับอ่านและแก้ไฟล์ `.md` ของโปรเจกต์ — login ผู้ใช้เดียวจาก `.env`, บันทึกแล้ว git commit อัตโนมัติ, ดูประวัติเป็น git graph

- อ่าน/แก้: `docs/**/*.md` · สร้างไฟล์ใหม่ได้เฉพาะใน `docs/`
- `.claude/skills/**/*.md` ซ่อนไว้ — ตั้ง `SHOW_SKILLS=true` ใน `.env` เพื่อแสดง
- ต้อง login ก่อนทุกอย่าง (รวมการอ่าน) — ยกเว้น agent ที่เข้าผ่าน **MCP ลิงก์ลับ** (ดูหัวข้อ MCP)
- ไม่ push ขึ้น remote เอง — push ด้วยมือบน VPS
- กติกาความปลอดภัย: `.claude/skills/security/SKILL.md`

## รันในเครื่อง

```bash
cd viewer
npm install
cp .env.example .env
node hash-password.js        # ใส่รหัสผ่าน แล้วคัดลอก 3 บรรทัดที่ได้ไปแทนใน .env
npm start                    # http://127.0.0.1:3131
```

## Deploy บน VPS (Docker + Caddy)

1. clone repo เอกสารไว้บน VPS เช่น `/srv/senior-docs`
2. สร้าง `.env`
   ```bash
   cd /srv/senior-docs/viewer
   cp .env.example .env
   docker run --rm -it -v "$PWD":/app -w /app node:22-alpine node hash-password.js
   # แก้ .env: ใส่ VIEWER_USER, VIEWER_PASS_HASH, SESSION_SECRET (และ MCP_TOKEN ถ้าจะเปิด MCP)
   # และตั้ง COOKIE_SECURE=true, TRUST_PROXY=true
   chmod 600 .env
   ```
3. รัน (ใช้ uid/gid ของเจ้าของ repo เพื่อให้เขียนไฟล์และ commit ได้)
   ```bash
   UID=$(id -u) GID=$(id -g) docker compose up -d --build
   ```
4. Caddy (`/etc/caddy/Caddyfile`) — HTTPS อัตโนมัติ
   ```
   docs.example.com {
       reverse_proxy 127.0.0.1:3131
   }
   ```
5. Firewall เปิดเฉพาะ 22 / 80 / 443

### อัปเดต / ดู log

```bash
git pull && UID=$(id -u) GID=$(id -g) docker compose up -d --build
docker compose logs -f
```

### Push การแก้ไขขึ้น GitHub

viewer commit ไว้ในเครื่อง VPS เท่านั้น เมื่ออยากส่งขึ้น remote:

```bash
cd /srv/senior-docs && git pull --rebase && git push
```

## ตัวแปรใน `.env`

| ตัวแปร | ค่าเริ่ม | ความหมาย |
|---|---|---|
| `VIEWER_USER` | — | ชื่อผู้ใช้ (จำเป็น) |
| `VIEWER_PASS_HASH` | — | hash scrypt จาก `hash-password.js` (จำเป็น) |
| `SESSION_SECRET` | — | สุ่ม ≥ 32 ตัวอักษร (จำเป็น) — เปลี่ยนค่า = ทุกคนถูก logout |
| `PORT` / `HOST` | `3131` / `127.0.0.1` | |
| `COOKIE_SECURE` | `false` | `true` เมื่ออยู่หลัง HTTPS |
| `TRUST_PROXY` | `false` | `true` เมื่ออยู่หลัง Caddy เพื่อให้ rate limit ใช้ IP จริง |
| `SESSION_DAYS` | `7` | อายุ session |
| `DOCS_ROOT` | `..` | root ของ repo เอกสาร |
| `GIT_AUTOCOMMIT` | `true` | commit ทุกครั้งที่บันทึก |
| `GIT_AUTHOR_NAME` / `GIT_AUTHOR_EMAIL` | `docs-viewer` | ผู้เขียน commit |
| `SHOW_SKILLS` | `false` | `true` = แสดงและแก้ไฟล์ใน `.claude/skills/` ได้ |
| `MCP_TOKEN` | — | ตั้ง = เปิด MCP ที่ `/mcp/<MCP_TOKEN>` · ไม่ตั้ง = ปิด |
| `MCP_AUTHOR_NAME` / `MCP_AUTHOR_EMAIL` | `mcp-agent` | ผู้เขียน commit ที่มาจาก agent |

## MCP — ให้ agent อ่าน/แก้เอกสาร

ลิงก์: `https://docs.example.com/mcp/<MCP_TOKEN>` — **ลิงก์นี้คือรหัสผ่าน** อย่าแปะในที่สาธารณะ ถ้าหลุดให้เปลี่ยน `MCP_TOKEN` แล้ว restart

| Tool | ทำอะไร |
|---|---|
| `list_files` | รายการไฟล์ทั้งหมด |
| `read_file` | อ่านไฟล์ + ได้ `sha` |
| `search` | ค้นข้อความทุกไฟล์ |
| `edit_file` | แทนข้อความส่วนเดียว (ต้องส่ง `sha`) |
| `write_file` | เขียนทับทั้งไฟล์ (ต้องส่ง `sha`) |
| `create_file` | สร้างไฟล์ใหม่ใน `docs/` |
| `git_log` | ประวัติ commit แบบกราฟ |

ไม่มี tool ลบไฟล์ · ทุกการแก้ commit ในชื่อ `mcp-agent` (ดูแยกได้ใน git graph)

**เพิ่มใน client**

- **Claude Code**
  ```bash
  claude mcp add --transport http senior-docs https://docs.example.com/mcp/<MCP_TOKEN>
  ```
- **claude.ai / Claude Desktop**: Settings → Connectors → Add custom connector → วาง URL
- **Cursor** (`.cursor/mcp.json`) / client อื่นที่รองรับ Streamable HTTP
  ```json
  { "mcpServers": { "senior-docs": { "url": "https://docs.example.com/mcp/<MCP_TOKEN>" } } }
  ```

> อย่า commit ไฟล์ config ของ client ที่มีลิงก์นี้ (เช่น `.mcp.json`, `.cursor/mcp.json`) ขึ้น git

## คีย์ลัด

| คีย์ | ทำอะไร |
|---|---|
| `Ctrl/Cmd + S` | บันทึก (ในโหมดแก้) |
| `Esc` | กลับโหมดอ่าน |
| `Tab` | เยื้อง 2 ช่องใน editor |

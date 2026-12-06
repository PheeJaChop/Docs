// สร้างค่า VIEWER_PASS_HASH, SESSION_SECRET และ MCP_TOKEN สำหรับ .env
// ใช้: node hash-password.js            (ถามรหัสผ่านแบบไม่แสดงบนจอ)
//      node hash-password.js <password> (ไม่แนะนำ — รหัสจะติดใน shell history)
import crypto from 'node:crypto';
import readline from 'node:readline';

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const password = process.argv[2] ?? await ask('รหัสผ่าน: ');
if (!password || password.length < 10) {
  console.error('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
  process.exit(1);
}
const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(password, salt, 64);
console.log(`VIEWER_PASS_HASH=scrypt:${salt.toString("base64url")}:${hash.toString("base64url")}`);
console.log(`SESSION_SECRET=${crypto.randomBytes(32).toString('base64url')}`);
console.log(`MCP_TOKEN=${crypto.randomBytes(32).toString('base64url')}`);

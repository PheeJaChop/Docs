const form = document.getElementById('login-form');
const errorEl = document.getElementById('error');
const submit = document.getElementById('submit');

document.getElementById('theme-btn').addEventListener('click', () => window.dvToggleTheme());

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  submit.disabled = true;
  submit.textContent = 'กำลังเข้าสู่ระบบ…';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'docs-viewer' },
      body: JSON.stringify({ username: form.username.value, password: form.password.value }),
    });
    if (res.ok) {
      // browsers keep the #fragment across the server's 302 to /login
      const next = location.hash;
      location.href = '/' + (next.startsWith('#/') ? next : '');
      return;
    }
    const data = await res.json().catch(() => ({}));
    errorEl.textContent = data.error || 'เข้าสู่ระบบไม่สำเร็จ';
    form.password.value = '';
    form.password.focus();
  } catch {
    errorEl.textContent = 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้';
  } finally {
    submit.disabled = false;
    submit.textContent = 'เข้าสู่ระบบ';
  }
});

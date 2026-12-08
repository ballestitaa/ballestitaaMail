(() => {
  const root = document.documentElement;
  const saved = localStorage.getItem('theme');
  if (saved) root.dataset.theme = saved;
  document.getElementById('theme').onclick = () => {
    const t = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = t; localStorage.setItem('theme', t);
  };
  const f = document.getElementById('f'), err = document.getElementById('err');
  f.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = '';
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
      if (r.ok) { location.href = '/'; return; }
      err.textContent = (await r.json().catch(() => ({}))).error || 'No se pudo entrar';
    } catch { err.textContent = 'Sin conexión'; }
    btn.disabled = false;
  };
})();

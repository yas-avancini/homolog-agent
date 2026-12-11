// App de exemplo para experimentar o homolog-agent: uma tela de login e uma área logada.
// Tem dois defeitos de propósito, para o agente acusar:
//   - UX: o botão Entrar é verde, e no protótipo ele é roxo e diz "Acessar conta";
//   - técnico: a área logada chama /api/avisos, que devolve 500.
//
//   QA_SENHA=uma-senha node exemplo/servidor.mjs     (porta 3000, ou PORT)
import { createServer } from 'node:http';

const SENHA = process.env.QA_SENHA;
if (!SENHA) {
  console.error('Defina QA_SENHA (a senha do usuário de teste).');
  process.exit(2);
}

const estilo = `body{font:16px system-ui;margin:0;background:#f5f5fa;color:#1f2430}
main{max-width:380px;margin:80px auto;background:#fff;padding:32px;border-radius:12px;box-shadow:0 2px 12px #0001}
h1{margin:0 0 24px;font-size:24px}label{display:block;margin:12px 0 4px;font-size:14px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #cfd3dc;border-radius:8px;font-size:16px}
button{margin-top:20px;width:100%;padding:12px;border:0;border-radius:8px;color:#fff;font-size:16px;cursor:pointer}
nav{display:flex;justify-content:space-between;align-items:center;background:#fff;padding:12px 24px;box-shadow:0 1px 4px #0001}
#erro{color:#c0392b;font-size:14px;min-height:20px;margin-top:12px}`;

const login = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Entrar</title><style>${estilo}</style>
<main><h1>Entrar na sua conta</h1>
<form id="f"><label for="email">E-mail</label><input id="email" type="email" autocomplete="username">
<label for="senha">Senha</label><input id="senha" type="password" autocomplete="current-password">
<button style="background:#1e8a4c">Entrar</button><div id="erro" role="alert"></div></form></main>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email.value, senha: senha.value }) });
  if (r.ok) location.href = '/painel';
  else document.getElementById('erro').textContent = 'E-mail ou senha incorretos';
});
</script></html>`;

const painel = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Painel</title><style>${estilo}</style>
<nav><b>Minha Empresa</b><a href="/">Sair</a></nav>
<main><h1>Bem-vindo, Teste!</h1><p>Você está na sua área.</p><p id="avisos">Carregando avisos…</p></main>
<script>
fetch('/api/avisos').then((r) => r.json()).then((a) => { avisos.textContent = a.texto; })
  .catch(() => { console.error('Falha ao carregar avisos'); });
</script></html>`;

const servidor = createServer(async (req, res) => {
  const html = (corpo) =>
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(corpo);
  if (req.method === 'GET' && req.url === '/') return html(login);
  if (req.method === 'GET' && req.url === '/painel') return html(painel);
  if (req.method === 'POST' && req.url === '/api/login') {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    const { email, senha } = JSON.parse(corpo || '{}');
    const ok = email === 'teste@exemplo.com' && senha === SENHA;
    return res.writeHead(ok ? 204 : 401).end();
  }
  if (req.url === '/api/avisos') return res.writeHead(500).end('erro interno');
  res.writeHead(404).end();
});

const porta = Number(process.env.PORT ?? 3000);
servidor.listen(porta, '127.0.0.1', () =>
  console.log(`App de exemplo em http://127.0.0.1:${porta}`),
);

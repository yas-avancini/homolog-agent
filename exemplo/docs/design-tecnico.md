# Design técnico: login e painel

## Login

- O formulário envia `POST /api/login` com corpo JSON `{ "email", "senha" }`.
- Credenciais corretas: resposta `204`, e o front redireciona para `/painel`.
- Credenciais erradas: resposta `401`, e o front mostra "E-mail ou senha incorretos" sem sair da tela.
- A senha nunca aparece na URL nem em query string.
- A resposta do login chega em menos de 500 ms.

## Painel

- Ao abrir, o painel chama `GET /api/avisos`, que responde `200` com JSON `{ "texto": string }`.
- O texto de avisos substitui "Carregando avisos…".
- A sessão é guardada em cookie `HttpOnly` (não acessível pelo JavaScript da página).

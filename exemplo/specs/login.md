# Login

Spec da tela de login do app de exemplo. Cada "## Cenário" vira um caso de teste.

## Cenário: login com sucesso

id: login

### Objetivo

Na tela inicial, faça login com o e-mail "teste@exemplo.com" e a senha {{QA_SENHA}}.

### Critérios de aceite

- Depois do login aparece a mensagem de boas-vindas com o nome do usuário
- O menu mostra a opção Sair

### Protótipo

- Tela de login: ../prototipo/login.png

## Cenário: senha errada

### Objetivo

Na tela inicial, tente entrar com o e-mail "teste@exemplo.com" e a senha "senha-errada".

### Critérios de aceite

- Dado que a senha está errada, quando clico em Entrar, então aparece uma mensagem dizendo que o e-mail ou a senha estão incorretos
- A pessoa continua na tela de login

# homolog-agent

Agente de QA que testa sua aplicação no navegador, como uma pessoa, e devolve três avaliações por caso de teste:

| Avaliação     | O que responde                                        | De onde vem                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Funcional** | O fluxo atende cada critério de aceite?               | O agente executa o objetivo e confere cada critério na página                                                                                                                                               |
| **UX**        | A tela implementada bate com o protótipo?             | O agente compara o screenshot com as telas exportadas do Figma (ou outra ferramenta) e lista as divergências por severidade                                                                                 |
| **Técnico**   | Tem erro? A implementação segue o design doc técnico? | Erros de JavaScript, `console.error` e respostas 5xx capturados direto do navegador, mais a validação dos requisitos do design doc (endpoints, métodos, status, formato dos dados) contra o tráfego de rede |

Roda na sua máquina, com a sua chave da Anthropic. Nada passa por servidor nosso.

## Como é o output

Trecho de uma execução real (resumida), contra o app de [`exemplo/`](exemplo), que tem defeitos de propósito.

**No terminal**, ao vivo: o cenário, o critério que o agente está verificando e cada ação dele.

```
2 caso(s) · claude-opus-5-5 · estimativa ≈ US$ 0.18 · teto US$ 1.00 (cobrado na sua conta da Anthropic)

▶ Cenário 1/2: login com sucesso (2 critérios)
    · agente → estilo, digitar, digitar
    → estilo "button" "Entrar"
    → digitar "E-mail" "teste@exemplo.com"
    → digitar "Senha" "{{QA_SENHA}}"
  ◆ Critério 1/2: Depois do login aparece a mensagem de boas-vindas com o nome do usuário
    → clicar "button" "Entrar"
    → esperar "Carregando avisos…" true 10  ✗ Não consegui: locator.waitFor: Timeout 10000ms exceeded.
    → ver_rede
    ✓ Critério 1 atendido: "Bem-vindo, Teste!" em /painel
    ✓ Critério 2 atendido: Link "Sair" na navegação
  ✓ 1. Depois do login aparece a mensagem de boas-vindas com o nome do usuário
  ✓ 2. O menu mostra a opção Sair
  FALHOU · funcional: atende · ux: divergente · técnico: com_erros · ≈ US$ 0.103

▶ Cenário 2/2: senha errada (2 critérios)
  …
  passou · funcional: atende · ux: sem_prototipo · técnico: sem_erros · ≈ US$ 0.053

1/2 cenários aprovados · gasto ≈ US$ 0.16
```

**No relatório** (`relatorio.html`), cada cenário e cada critério de aceite como aprovado ou não aprovado, com o motivo e o vídeo do teste:

![Tabela do relatório: cenários e critérios aprovados ou não, com botão para o vídeo](docs/relatorio-resumo.png)

"Ver detalhes" abre em pop-up o parecer do agente, as divergências com o protótipo, os erros técnicos, a validação do design doc e o passo a passo; "▶ Assistir" abre o vídeo:

![Detalhe de um cenário: critérios com evidência e divergências de UX com severidade](docs/relatorio-detalhe.png)

O mesmo resumo sai em `relatorio.docx` (abre no Word ou no Google Docs) e tudo em `resultado.json`, para integrar com outras ferramentas.

## Começando

Precisa de Node 22 ou mais novo.

Enquanto o pacote não está no npm, instale a partir do repo: `npm install && npm link` na pasta do `homolog-agent`, e use `homolog-agent` no lugar de `npx homolog-agent`.

```bash
npx playwright install chromium    # só na primeira vez
npx homolog-agent init             # cria homolog.config.json e specs/login.md
export ANTHROPIC_API_KEY=...       # ou num .env na pasta
npx homolog-agent run --ver        # roda e deixa você assistir
```

No fim sai um `relatorio.html` (com o vídeo de cada caso), um `relatorio.docx` e um `resultado.json` em `homolog-resultados/<data-hora>/`. O comando termina com código 0 se todos os casos passaram e 1 se algum falhou, o que serve para usar no CI.

## Specs com os critérios de aceite

Os casos de teste moram nas specs do produto, em Markdown. Cada `## Cenário` vira um caso:

```markdown
# Login

## Cenário: login com sucesso

### Objetivo

Faça login com o e-mail "teste@exemplo.com" e a senha {{QA_SENHA}}.

### Critérios de aceite

- Aparece a mensagem de boas-vindas com o nome do usuário
- Dado que errei a senha, quando clico em Entrar, então vejo um aviso

### Protótipo

- Tela de login: ../prototipo/login.png
```

- O id do caso sai do título (`login-com-sucesso`); para fixar outro, escreva `id: login` logo abaixo do título.
- Critérios podem ser frases soltas ou no formato Dado/Quando/Então.
- Caminhos do protótipo são relativos ao arquivo da spec.
- O protótipo também pode ser o link de um frame do Figma: `- Tela de login: https://www.figma.com/design/…?node-id=12-34` (no Figma, selecione a tela e use "Copy link to selection"). Na hora do teste o homolog-agent baixa a imagem e os valores exatos da tela (textos, cores, fontes, medidas), e o agente compara com o estilo calculado da página. Pede `FIGMA_TOKEN` (Figma → Settings → Security → Personal access tokens, só leitura de arquivos).
- Texto fora das seções (contexto, regras, links) é ignorado, então a spec continua servindo para o time.

### Specs a partir dos cards do Jira

```bash
npx homolog-agent importar-jira --jql "project = LOJA AND sprint in openSprints()"
```

Grava `specs/jira/<CHAVE>.md` para cada card com critérios de aceite: a seção "Critérios de aceite" (ou "Acceptance criteria") da descrição, ou um campo próprio com `"jira": { "campoCriterios": "customfield_10050" }`. A seção "Como testar" vira o objetivo; sem ela, vale a história do card. Link de frame do Figma no card vira protótipo. Cards sem critérios são listados e pulados. A importação sobrescreve as specs geradas: ajuste no card, não no arquivo.

Config: `"jira": { "site": "https://empresa.atlassian.net" }`. Credenciais em `JIRA_EMAIL` e `JIRA_API_TOKEN` (no ambiente ou no `.env`).

## A config

```json
{
  "url": "http://localhost:3000",
  "modelo": "claude-opus-5-5",
  "maxCusto": 2,
  "segredos": ["QA_SENHA"],
  "designTecnico": "docs/design-tecnico.md",
  "marca": { "nome": "QA da Minha Empresa", "cor": "#5b4bd6", "logo": "logo.png" },
  "specs": "specs"
}
```

| Campo               | Para que serve                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `url`               | Endereço testado. Fora da sua máquina, exige `"ambienteDeTeste": true`                   |
| `origensPermitidas` | Outras origens que a página pode chamar (CDN, API em outro domínio). O resto é bloqueado |
| `modelo`            | `claude-opus-5-5` (padrão), `claude-sonnet-5-5` (metade do preço) ou `claude-haiku-5-5`  |
| `esforco`           | `low`, `medium` (padrão) ou `high`. Mais esforço, revisão mais cuidadosa e mais cara     |
| `maxCusto`          | Teto de gasto da execução, em US$ (padrão 2). Ao bater, os casos restantes não rodam     |
| `maxPassos`         | Máximo de ações por caso (padrão 30)                                                     |
| `viewport`          | `{ "largura": 1280, "altura": 860 }`. Use a largura do frame do protótipo                |
| `segredos`          | Variáveis de ambiente usadas como `{{NOME}}` nos casos                                   |
| `designTecnico`     | Arquivo `.md` ou `.txt` com o design doc técnico (até 150 mil caracteres)                |
| `marca`             | Nome, cor e logo do relatório                                                            |
| `specs`             | Arquivo `.md` ou pasta de specs (ou uma lista deles)                                     |
| `casos`             | Casos direto no JSON (`id`, `objetivo`, `criterios`, `prototipo`), além dos das specs    |

Imagens do protótipo: `.png` ou `.jpg`, até 5 MB cada.

## Assistir o teste

- **Ao vivo na tela:** `--ver` abre o Chromium e desacelera cada ação.
- **Ao vivo no terminal (e no log do CI):** qual cenário está rodando, qual critério o agente está verificando e cada ação dele:

  ```
  ▶ Cenário 1/2: login com sucesso (2 critérios)
    ◆ Critério 1/2: Depois do login aparece a mensagem de boas-vindas
      → digitar "Senha" "{{QA_SENHA}}"
      → clicar "button" "Entrar"
      ✓ atendido: apareceu "Bem-vindo, Teste!"
    ◆ Critério 2/2: O menu mostra a opção Sair
  ```

- **Depois:** o relatório tem o vídeo de cada caso, o passo a passo com os prints e a tela final. `--sem-video` desliga a gravação.
- **Para compartilhar:** junto do HTML sai um `relatorio.docx`, que abre no Word e, subindo no Drive, vira Google Doc. Vídeo não toca dentro de documento, então ele vira link para o arquivo na mesma pasta (suba a pasta inteira). `homolog-agent relatorio <pasta>` refaz o HTML e o .docx de uma execução sem rodar nada.

O navegador do teste é um Chromium separado do seu, que começa cada caso sem cookies, logins nem extensões.

## Como cada avaliação decide

- **Funcional** atende quando todos os critérios de aceite foram verificados e atendidos.
- **UX**: divergência `alta` (muda o entendimento ou a ação) ou `media` (cor, tamanho, alinhamento, espaçamento visível) reprova; só `baixa` passa com ressalvas. É uma revisão visual feita pelo modelo, não uma comparação pixel a pixel: dados dinâmicos (nomes, datas) são ignorados.
- **Técnico** reprova com exceção de JavaScript, `console.error`, requisição que falhou, resposta 5xx, erro visto na tela ou requisito do design doc não atendido. Respostas 4xx aparecem como aviso, porque um 401 pode ser o esperado. Requisito que o navegador não mostra (banco, filas, infraestrutura) fica como não verificável e não reprova.

O caso passa quando as três avaliações passam.

## Segurança

- **Nunca aponte para produção.** O agente clica e envia formulários de verdade. Use ambiente de teste e contas de teste.
- **Senhas:** escreva `{{QA_SENHA}}` no caso e defina a variável de ambiente. O valor só é digitado no navegador; o modelo vê o marcador, e qualquer texto que volta da página, da rede ou vai para o relatório passa por uma máscara. Screenshots e vídeos não são mascarados (campo de senha aparece com bolinhas, mas campo de texto comum, não): não deixe segredo visível em campo aberto.
- **Tokens do Jira e do Figma:** só vão no cabeçalho das chamadas às APIs deles, nunca para o modelo, o log ou o relatório. Use tokens de leitura.
- **Instruções escondidas na página:** o texto da página é tratado como dado a verificar, nunca como ordem. Além disso, o agente não tem terminal, só navega no endereço testado, e o navegador bloqueia requisições para origens que você não liberou.

## Custo

Cada caso custa em torno de US$ 0,06 com `claude-opus-5-5`, ou US$ 0,12 com protótipo (as imagens pesam). O design doc vai em cache e quase não pesa a partir do segundo caso. O valor é cobrado na sua conta da Anthropic, e a CLI mostra a estimativa antes de rodar e o gasto no fim.

## Exemplo

`exemplo/` tem um app com login, o protótipo da tela e um design doc. O app tem defeitos de propósito, para ver o agente acusar: o botão está fora do protótipo e o endpoint de avisos devolve 500.

```bash
QA_SENHA=uma-senha npm run exemplo                 # em outro terminal
cd exemplo && QA_SENHA=uma-senha npx homolog-agent run --ver
```

## Desenvolvimento

```bash
npm test            # sem custo: usa um modelo falso, com Chromium de verdade
npm run format:check
```

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE): você pode instalar, testar e adaptar para uso não comercial (estudo, pesquisa, testes, projetos pessoais). Uso comercial precisa de autorização.

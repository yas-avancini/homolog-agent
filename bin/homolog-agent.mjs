#!/usr/bin/env node
// homolog-agent: testa sua aplicação no navegador com o Claude, usando a sua chave
// da Anthropic. Nada passa por servidor nosso: o navegador e o agente rodam aqui.
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EXEMPLO_CONFIG, EXEMPLO_SPEC, lerConfig } from '../src/config.mjs';
import { estimativaPorCaso } from '../src/agente.mjs';
import { exigirEnderecoPermitido } from '../src/navegador.mjs';
import { gravarDocx } from '../src/docx.mjs';
import { importarJira } from '../src/jira.mjs';
import { gravarRelatorio, rodarTudo } from '../src/rodar.mjs';
import { carregarSegredos } from '../src/segredos.mjs';

const AJUDA = `homolog-agent: agente de QA que testa sua aplicação no navegador.

Uso:
  homolog-agent init                 cria um homolog.config.json de exemplo
  homolog-agent run [opções]         roda os casos da config
  homolog-agent relatorio <pasta>    refaz o HTML e o .docx de uma execução
  homolog-agent importar-jira --jql "<JQL>"   grava uma spec por card do Jira

Opções do run:
  --config <arquivo>   padrão: homolog.config.json
  --caso <id>          roda só um caso
  --ver                abre o navegador na tela, devagar, para assistir ao vivo
  --sem-video          não grava o vídeo de cada caso (o padrão é gravar)
  --detalhes           no .docx, inclui UX, técnico e passo a passo (no HTML eles abrem em pop-up)
  --saida <pasta>      padrão: homolog-resultados/<data-hora>
  --max-custo <US$>    teto de gasto desta execução (sobrepõe a config)

Chave: defina ANTHROPIC_API_KEY (no ambiente ou num .env na pasta atual).
Jira: defina JIRA_EMAIL e JIRA_API_TOKEN, e "jira.site" na config.
Figma: protótipo por link do Figma pede FIGMA_TOKEN.
Resultado: 0 se todos os casos passaram, 1 se algum falhou, 2 se não deu para rodar.`;

const args = process.argv.slice(2);
const comando = args[0] && !args[0].startsWith('--') ? args.shift() : 'run';
const opcao = (nome) => {
  const i = args.indexOf(nome);
  return i >= 0 ? args[i + 1] : undefined;
};

function sair(mensagem) {
  console.error(mensagem);
  process.exit(2);
}

/** Logo da marca: `src` para o HTML (data: URI ou https) e o arquivo local para o .docx. */
function logoDaMarca(marca, pastaConfig) {
  if (!marca.logo) return {};
  if (marca.logo.startsWith('https://')) return { src: marca.logo };
  const arquivo = path.resolve(pastaConfig, marca.logo);
  const tipos = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
  };
  const tipo = tipos[path.extname(arquivo).toLowerCase()];
  if (!tipo || !existsSync(arquivo))
    sair(`"marca.logo": não achei a imagem ${arquivo} (.png, .jpg ou .svg)`);
  return {
    src: `data:${tipo};base64,${readFileSync(arquivo).toString('base64')}`,
    arquivo: tipo === 'image/svg+xml' ? undefined : arquivo,
  };
}

async function gravarSaidas(saida, resultados, marca, logo) {
  const detalhes = args.includes('--detalhes');
  const html = gravarRelatorio(saida, resultados, marca, logo.src);
  const docx = await gravarDocx(saida, resultados, marca, { logo: logo.arquivo, detalhes });
  console.log(`Relatório: ${html}\nDocumento: ${docx}  (abre no Word; no Drive vira Google Doc)`);
}

async function run() {
  try {
    process.loadEnvFile('.env');
  } catch {
    // sem .env: segue com as variáveis do ambiente
  }
  const arquivoConfig = opcao('--config') ?? 'homolog.config.json';
  let config;
  try {
    config = lerConfig(arquivoConfig);
    exigirEnderecoPermitido(config.url, config);
  } catch (error) {
    sair(error.message);
  }
  if (opcao('--max-custo') !== undefined) {
    const teto = Number(opcao('--max-custo'));
    if (!(teto > 0)) sair('--max-custo precisa ser um número maior que 0');
    config.maxCusto = teto;
  }
  if (opcao('--caso')) {
    config.casos = config.casos.filter((c) => c.id === opcao('--caso'));
    if (!config.casos.length) sair(`Nenhum caso com id "${opcao('--caso')}"`);
  }
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN)
    sair('Defina ANTHROPIC_API_KEY com a sua chave da Anthropic (no ambiente ou num .env).');

  let segredos;
  try {
    segredos = carregarSegredos(config.segredos);
  } catch (error) {
    sair(error.message);
  }
  if (config.casos.some((c) => c.prototipo.some((p) => p.figma)) && !process.env.FIGMA_TOKEN)
    sair(
      'Há protótipo no Figma: defina FIGMA_TOKEN (Figma → Settings → Security → Personal access tokens, com leitura de arquivos).',
    );

  const resposta = await fetch(config.url, { signal: AbortSignal.timeout(10_000) }).catch(
    () => null,
  );
  if (!resposta) sair(`A aplicação não responde em ${config.url}. Ela está rodando?`);

  const estimativa = config.casos.reduce(
    (t, c) => t + estimativaPorCaso(config.modelo, c.prototipo.length > 0),
    0,
  );
  console.log(
    `${config.casos.length} caso(s) · ${config.modelo} · estimativa ≈ US$ ${estimativa.toFixed(2)} · teto US$ ${config.maxCusto.toFixed(2)} (cobrado na sua conta da Anthropic)`,
  );

  const pastaConfig = path.dirname(path.resolve(arquivoConfig));
  const logo = logoDaMarca(config.marca, pastaConfig);
  const saida = path.resolve(
    opcao('--saida') ??
      path.join('homolog-resultados', new Date().toISOString().replace(/[:.]/g, '-')),
  );

  let execucao;
  try {
    execucao = await rodarTudo({
      config,
      client: new Anthropic({ timeout: 180_000, maxRetries: 2 }),
      segredos,
      saida,
      ver: args.includes('--ver'),
      video: !args.includes('--sem-video'),
      log: (linha) => console.log(linha),
      figma: { token: process.env.FIGMA_TOKEN },
    });
  } catch (error) {
    if (/Executable doesn't exist|browserType\.launch/.test(error.message))
      sair('Falta o Chromium do Playwright. Rode: npx playwright install chromium');
    throw error;
  }

  const { resultados, gasto } = execucao;
  const aprovados = resultados.filter((r) => r.status === 'passou').length;
  console.log(
    `\n${aprovados}/${resultados.length} cenários aprovados · gasto ≈ US$ ${gasto.toFixed(2)}`,
  );
  await gravarSaidas(saida, resultados, config.marca, logo);
  process.exitCode = aprovados === resultados.length ? 0 : 1;
}

/** Refaz o HTML e o .docx de uma execução a partir do resultado.json, sem rodar nada. */
async function relatorio() {
  const pasta = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--config');
  if (!pasta)
    sair('Uso: homolog-agent relatorio <pasta-da-execução> [--config homolog.config.json]');
  let resultados;
  try {
    resultados = JSON.parse(readFileSync(path.join(pasta, 'resultado.json'), 'utf8'));
  } catch {
    sair(`Não achei ${path.join(pasta, 'resultado.json')}`);
  }
  const arquivoConfig = opcao('--config') ?? 'homolog.config.json';
  let config;
  try {
    config = lerConfig(arquivoConfig);
  } catch (error) {
    sair(error.message);
  }
  // Execuções antigas não guardavam título e critérios: completa pela config.
  for (const r of resultados) {
    const caso = config.casos.find((c) => c.id === r.caso);
    r.titulo ??= caso?.titulo;
    r.criterios ??= caso?.criterios;
  }
  const logo = logoDaMarca(config.marca, path.dirname(path.resolve(arquivoConfig)));
  await gravarSaidas(path.resolve(pasta), resultados, config.marca, logo);
}

async function importarDoJira() {
  try {
    process.loadEnvFile('.env');
  } catch {
    // sem .env: segue com as variáveis do ambiente
  }
  const jql = opcao('--jql');
  if (!jql)
    sair('Uso: homolog-agent importar-jira --jql "project = PROJ AND sprint in openSprints()"');
  let config;
  try {
    config = lerConfig(opcao('--config') ?? 'homolog.config.json', { exigirCasos: false });
  } catch (error) {
    sair(error.message);
  }
  if (!config.jira)
    sair('Configure "jira": { "site": "https://empresa.atlassian.net" } na config.');
  const pasta = opcao('--pasta') ? path.resolve(opcao('--pasta')) : config.jira.pasta;
  let r;
  try {
    r = await importarJira({ jira: config.jira, jql, pasta });
  } catch (error) {
    sair(error.message);
  }
  console.log(`${r.gravados.length} spec(s) gravada(s) em ${pasta}`);
  if (r.pulados.length)
    console.log(
      `Sem critérios de aceite (pulados): ${r.pulados.join(', ')}. Escreva uma seção "Critérios de aceite" na descrição do card.`,
    );
  if (r.gravados.length) console.log('Confira as specs e rode: homolog-agent run');
}

function init() {
  const arquivo = opcao('--config') ?? 'homolog.config.json';
  if (existsSync(arquivo)) sair(`${arquivo} já existe; não vou sobrescrever.`);
  writeFileSync(arquivo, `${JSON.stringify(EXEMPLO_CONFIG, null, 2)}\n`);
  const spec = path.join(path.dirname(arquivo), 'specs', 'login.md');
  if (!existsSync(spec)) {
    mkdirSync(path.dirname(spec), { recursive: true });
    writeFileSync(spec, EXEMPLO_SPEC);
  }
  console.log(`Criei ${arquivo} e ${spec}. Próximos passos:
  1. Ajuste "url" na config e escreva os cenários nas specs (objetivo + critérios de aceite).
  2. Exporte as telas do protótipo (Figma etc.) em .png e aponte na seção "Protótipo" da spec.
  3. Aponte o design doc técnico em "designTecnico" (ou tire o campo).
  4. Defina ANTHROPIC_API_KEY e os segredos (ex.: QA_SENHA) no ambiente ou num .env.
  5. npx playwright install chromium   (só na primeira vez)
  6. homolog-agent run --ver`);
}

if (comando === 'help' || args.includes('--help')) console.log(AJUDA);
else if (comando === 'init') init();
else if (comando === 'run') await run();
else if (comando === 'relatorio') await relatorio();
else if (comando === 'importar-jira') await importarDoJira();
else {
  console.error(`Comando desconhecido: ${comando}\n\n${AJUDA}`);
  process.exitCode = 2;
}

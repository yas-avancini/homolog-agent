// Lê e valida o homolog.config.json do projeto testado.
import { lerLinkFigma } from './figma.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { lerSpecs } from './specs.mjs';

// Preço de tabela (US$ por milhão de tokens). `fallback`: se o modelo aceita o
// fallback do servidor quando recusa um pedido (Claude Haiku 5.5 não aceita).
export const MODELOS = {
  'claude-opus-5-5': { entrada: 4, cache: 0.2, saida: 20, fallback: true },
  'claude-sonnet-5-5': { entrada: 2, cache: 0.1, saida: 10, fallback: true },
  'claude-haiku-5-5': { entrada: 0.1, cache: 0.01, saida: 0.5, fallback: false },
};
const ESFORCOS = ['low', 'medium', 'high'];
const PADRAO = {
  modelo: 'claude-opus-5-5',
  esforco: 'medium',
  maxCusto: 2,
  maxPassos: 30,
  viewport: { largura: 1280, altura: 860 },
  marca: { nome: 'Relatório de QA', cor: '#5b4bd6' },
};
const NOME_SEGREDO = /^[A-Z_][A-Z0-9_]*$/;
const ID_CASO = /^[a-z0-9][a-z0-9-]*$/;
const LIMITE_DESIGN = 150_000; // caracteres (≈ 40 mil tokens)
const FORMATOS_IMAGEM = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

const ehTexto = (v) => typeof v === 'string' && v.trim().length > 0;
const ehListaDeTextos = (v) => Array.isArray(v) && v.length > 0 && v.every(ehTexto);

function urlHttp(valor) {
  try {
    const url = new URL(valor);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** Valida a config já lida. `pasta` é onde está o arquivo (para resolver as imagens). */
export function validarConfig(bruto, pasta, { exigirCasos = true } = {}) {
  const erros = [];
  const c = bruto && typeof bruto === 'object' ? bruto : {};

  const url = urlHttp(c.url);
  if (!url) erros.push('"url" precisa ser um endereço http(s), ex.: "http://localhost:3000"');

  const origensPermitidas = [];
  for (const o of c.origensPermitidas ?? []) {
    const u = urlHttp(o);
    if (u) origensPermitidas.push(u.origin);
    else erros.push(`"origensPermitidas": "${o}" não é um endereço http(s)`);
  }

  const modelo = c.modelo ?? PADRAO.modelo;
  if (!MODELOS[modelo])
    erros.push(`"modelo" precisa ser um de: ${Object.keys(MODELOS).join(', ')}`);

  const esforco = c.esforco ?? PADRAO.esforco;
  if (!ESFORCOS.includes(esforco))
    erros.push(`"esforco" precisa ser um de: ${ESFORCOS.join(', ')}`);

  const maxCusto = c.maxCusto ?? PADRAO.maxCusto;
  if (typeof maxCusto !== 'number' || !(maxCusto > 0))
    erros.push('"maxCusto" precisa ser um número maior que 0 (em US$)');

  const maxPassos = c.maxPassos ?? PADRAO.maxPassos;
  if (!Number.isInteger(maxPassos) || maxPassos < 5 || maxPassos > 100)
    erros.push('"maxPassos" precisa ser um inteiro entre 5 e 100');

  const viewport = { ...PADRAO.viewport, ...(c.viewport ?? {}) };
  for (const lado of ['largura', 'altura'])
    if (!Number.isInteger(viewport[lado]) || viewport[lado] < 320 || viewport[lado] > 3840)
      erros.push(`"viewport.${lado}" precisa ser um inteiro entre 320 e 3840`);

  const segredos = c.segredos ?? [];
  if (!Array.isArray(segredos) || !segredos.every((s) => NOME_SEGREDO.test(s)))
    erros.push('"segredos" é uma lista de nomes de variável de ambiente, ex.: ["QA_SENHA"]');

  const marca = { ...PADRAO.marca, ...(c.marca ?? {}) };
  if (!ehTexto(marca.nome)) erros.push('"marca.nome" não pode ser vazio');
  if (!/^#[0-9a-fA-F]{6}$/.test(marca.cor))
    erros.push('"marca.cor" precisa ser uma cor hex, ex.: "#5b4bd6"');
  if (marca.logo !== undefined && !ehTexto(marca.logo))
    erros.push('"marca.logo" é o caminho de uma imagem ou um endereço https');

  let jira = null;
  if (c.jira !== undefined) {
    const site = urlHttp(c.jira?.site);
    if (!site || site.protocol !== 'https:')
      erros.push('"jira.site" é o endereço do seu Jira, ex.: "https://empresa.atlassian.net"');
    if (c.jira?.campoCriterios !== undefined && !/^customfield_\d+$/.test(c.jira.campoCriterios))
      erros.push('"jira.campoCriterios" é o id do campo, ex.: "customfield_10050"');
    jira = {
      site: site?.origin,
      campoCriterios: c.jira?.campoCriterios,
      pasta: path.resolve(pasta, c.jira?.pasta ?? 'specs/jira'),
    };
  }

  let designTecnico = null;
  if (c.designTecnico !== undefined) {
    if (!ehTexto(c.designTecnico) || !/\.(md|txt)$/i.test(c.designTecnico))
      erros.push('"designTecnico" é o caminho de um arquivo .md ou .txt');
    else designTecnico = path.resolve(pasta, c.designTecnico);
  }

  const casos = [];
  const ids = new Set();
  if (exigirCasos && (!Array.isArray(c.casos) || c.casos.length === 0))
    erros.push('Nenhum caso: escreva em "casos" ou aponte arquivos de spec em "specs"');
  for (const [i, caso] of (Array.isArray(c.casos) ? c.casos : []).entries()) {
    const onde = caso?.origem ?? `casos[${i}]`;
    if (!ID_CASO.test(caso?.id ?? ''))
      erros.push(`${onde}.id: use letras minúsculas, números e hífen`);
    else if (ids.has(caso.id)) erros.push(`${onde}.id: "${caso.id}" repetido`);
    ids.add(caso?.id);
    if (!ehTexto(caso?.objetivo)) erros.push(`${onde}.objetivo não pode ser vazio`);
    if (!ehListaDeTextos(caso?.criterios))
      erros.push(`${onde}.criterios: liste os critérios de aceite (pelo menos um)`);
    const prototipo = [];
    for (const [j, p] of (caso?.prototipo ?? []).entries()) {
      if (p?.figma !== undefined) {
        const alvo = lerLinkFigma(p.figma);
        if (!ehTexto(p?.tela) || !alvo?.no)
          erros.push(
            `${onde}.prototipo[${j}]: "figma" é o link de um frame (com node-id): no Figma, selecione a tela e use "Copy link to selection"`,
          );
        else prototipo.push({ tela: p.tela, figma: p.figma, formato: 'image/png' });
        continue;
      }
      const formato = FORMATOS_IMAGEM[path.extname(p?.imagem ?? '').toLowerCase()];
      if (!ehTexto(p?.tela) || !formato) {
        erros.push(`${onde}.prototipo[${j}]: informe "tela" e "imagem" (.png ou .jpg)`);
        continue;
      }
      prototipo.push({ tela: p.tela, imagem: path.resolve(pasta, p.imagem), formato });
    }
    casos.push({
      id: caso?.id,
      titulo: caso?.titulo,
      objetivo: caso?.objetivo,
      criterios: caso?.criterios,
      prototipo,
    });
  }

  if (erros.length) throw new Error(`Config inválida:\n- ${erros.join('\n- ')}`);
  return {
    url: url.href,
    ambienteDeTeste: c.ambienteDeTeste === true,
    origensPermitidas,
    modelo,
    esforco,
    maxCusto,
    maxPassos,
    viewport,
    segredos,
    marca,
    designTecnico,
    jira,
    casos,
  };
}

/** Lê o design doc técnico declarado na config (ou devolve null). */
export function lerDesignTecnico(arquivo) {
  if (!arquivo) return null;
  let texto;
  try {
    texto = readFileSync(arquivo, 'utf8');
  } catch {
    throw new Error(`Design doc técnico não encontrado: ${arquivo}`);
  }
  if (texto.length > LIMITE_DESIGN)
    throw new Error(
      `${arquivo} tem ${texto.length} caracteres; o limite é ${LIMITE_DESIGN}. Aponte só a parte que este teste cobre.`,
    );
  return texto;
}

/** `exigirCasos: false` serve para comandos que não rodam teste (ex.: importar-jira). */
export function lerConfig(arquivo, { exigirCasos = true } = {}) {
  let texto;
  try {
    texto = readFileSync(arquivo, 'utf8');
  } catch {
    throw new Error(`Não achei ${arquivo}. Rode "homolog-agent init" para criar um.`);
  }
  let bruto;
  try {
    bruto = JSON.parse(texto);
  } catch (error) {
    throw new Error(`${arquivo} não é um JSON válido: ${error.message}`);
  }
  const pasta = path.dirname(path.resolve(arquivo));
  // "specs": arquivo .md ou pasta (ou lista deles); os cenários viram casos, depois dos de "casos".
  if (bruto?.specs !== undefined && exigirCasos) {
    const caminhos = [bruto.specs].flat();
    if (!caminhos.every((c) => typeof c === 'string' && c.trim()))
      throw new Error(
        'Config inválida:\n- "specs" é um caminho (arquivo .md ou pasta) ou uma lista deles',
      );
    bruto.casos = [
      ...(Array.isArray(bruto.casos) ? bruto.casos : []),
      ...caminhos.flatMap((c) => lerSpecs(path.resolve(pasta, c))),
    ];
  }
  return validarConfig(bruto, pasta, { exigirCasos });
}

export const EXEMPLO_CONFIG = {
  url: 'http://localhost:3000',
  modelo: PADRAO.modelo,
  maxCusto: PADRAO.maxCusto,
  segredos: ['QA_SENHA'],
  designTecnico: 'docs/design-tecnico.md',
  marca: { nome: 'QA da Minha Empresa', cor: PADRAO.marca.cor },
  specs: 'specs',
};

export const EXEMPLO_SPEC = `# Login

Cada "## Cenário" vira um caso de teste.

## Cenário: login com sucesso

### Objetivo

Na tela inicial, faça login com o e-mail "teste@exemplo.com" e a senha {{QA_SENHA}}.

### Critérios de aceite

- Depois do login aparece a mensagem de boas-vindas com o nome do usuário
- O menu mostra a opção Sair

### Protótipo

- Tela de login: ../prototipo/login.png
`;

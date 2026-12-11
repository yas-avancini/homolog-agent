// Importa cards do Jira Cloud como specs: cada card com critérios de aceite vira
// um arquivo specs/jira/<CHAVE>.md, no mesmo formato das specs escritas à mão.
//
// De onde vem cada parte do card:
//   - critérios: a seção "Critérios de aceite" (ou "Acceptance criteria") da
//     descrição, ou um campo próprio, se a config apontar `jira.campoCriterios`;
//   - objetivo: a seção "Como testar" (ou "Passos"), se houver; senão o título
//     e o resto da descrição (a história do usuário);
//   - protótipo: link de frame do Figma no card vira a seção "Protótipo" da spec.
//
// Autenticação: e-mail + token de API do Jira, nas variáveis JIRA_EMAIL e
// JIRA_API_TOKEN. O token nunca vai para log nem para a spec.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lerLinkFigma } from './figma.mjs';

const MAX_CARDS = 200;
const SECAO_CRITERIOS = /^(crit[ée]rios? de aceit(e|a[çc][ãa]o)|acceptance criteria|ac)\s*:?$/i;
const SECAO_OBJETIVO =
  /^(como testar|passos( para testar)?|roteiro de teste|how to test|steps)\s*:?$/i;
// Seções que não entram no objetivo do teste.
const SECAO_FORA = /^(fora de escopo|out of scope|n[ãa]o faz parte)\s*:?$/i;
const LINK_FIGMA = /https:\/\/(www\.)?figma\.com\/[^\s)"'\]]+/g;

// --- ADF (Atlassian Document Format) → linhas de texto -----------------------

const textoInline = (nos = []) =>
  nos
    .map((n) => {
      if (n.type === 'text') {
        const link = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
        return link && link !== n.text ? `${n.text} (${link})` : n.text;
      }
      if (n.type === 'hardBreak') return '\n';
      if (n.type === 'inlineCard' || n.type === 'blockCard') return n.attrs?.url ?? '';
      if (n.type === 'mention' || n.type === 'emoji') return n.attrs?.text ?? '';
      if (n.type === 'status') return n.attrs?.text ?? '';
      return textoInline(n.content);
    })
    .join('');

/** Converte um documento ADF em blocos { tipo: 'titulo' | 'paragrafo' | 'item', texto }. */
export function adfEmBlocos(no) {
  if (!no) return [];
  if (typeof no === 'string')
    return no
      .split(/\r?\n/)
      .map((l) => linhaDeTexto(l))
      .filter(Boolean);
  const blocos = [];
  const visitar = (n) => {
    switch (n.type) {
      case 'heading':
        blocos.push({ tipo: 'titulo', texto: textoInline(n.content).trim() });
        return;
      case 'paragraph': {
        const texto = textoInline(n.content).trim();
        if (!texto) return;
        // Parágrafo só em negrito ("**Critérios de aceite**") faz papel de título.
        const soNegrito =
          n.content?.length &&
          n.content.every(
            (c) => c.type !== 'text' || c.marks?.some((m) => m.type === 'strong') || !c.text.trim(),
          );
        blocos.push({ tipo: soNegrito ? 'titulo' : 'paragrafo', texto });
        return;
      }
      case 'listItem':
      case 'taskItem': {
        const texto = (n.content ?? [])
          .filter((c) => !['bulletList', 'orderedList', 'taskList'].includes(c.type))
          .map((c) => (c.type === 'text' ? c.text : textoInline(c.content ?? [c])))
          .join(' ')
          .trim();
        if (texto) blocos.push({ tipo: 'item', texto });
        (n.content ?? []).filter((c) => /List$/.test(c.type)).forEach(visitar);
        return;
      }
      case 'codeBlock':
        blocos.push({ tipo: 'paragrafo', texto: textoInline(n.content) });
        return;
      default:
        (n.content ?? []).forEach(visitar);
    }
  };
  visitar(no);
  return blocos;
}

// Campo em texto puro (Jira Server/Data Center ou campo de texto simples).
function linhaDeTexto(linha) {
  const l = linha.trim();
  if (!l) return null;
  const item = l.match(/^([-*•]|\d+[.)]|\[[ xX]?\])\s+(.+)$/);
  if (item) return { tipo: 'item', texto: item[2].trim() };
  const titulo = l.match(/^(h\d\.|#+)\s*(.+)$/) ?? l.match(/^\*(.+)\*$/);
  if (titulo) return { tipo: 'titulo', texto: (titulo[2] ?? titulo[1]).trim() };
  return { tipo: 'paragrafo', texto: l };
}

/** Separa os blocos em seções pelo título. Blocos antes do primeiro título ficam em `''`. */
function secoes(blocos) {
  const mapa = [{ titulo: '', blocos: [] }];
  for (const b of blocos) {
    if (b.tipo === 'titulo')
      mapa.push({ titulo: b.texto.replace(/[*_:]+/g, '').trim(), blocos: [] });
    else mapa.at(-1).blocos.push(b);
  }
  return mapa;
}

const naoVazio = (t) => t.replace(/\s+/g, ' ').trim();

/**
 * Converte um card (como a API de busca devolve) no texto de uma spec, ou
 * `null` se ele não tem critérios de aceite.
 */
export function cardEmSpec(card, { site, campoCriterios } = {}) {
  const f = card.fields ?? {};
  const blocosDescricao = adfEmBlocos(f.description);
  const partes = secoes(blocosDescricao);

  let criterios;
  if (campoCriterios && f[campoCriterios]) {
    const blocos = adfEmBlocos(f[campoCriterios]);
    const itens = blocos.filter((b) => b.tipo === 'item');
    criterios = (itens.length ? itens : blocos.filter((b) => b.tipo === 'paragrafo')).map((b) =>
      naoVazio(b.texto),
    );
  } else {
    const secao = partes.find((s) => SECAO_CRITERIOS.test(s.titulo));
    criterios = (secao?.blocos ?? []).map((b) => naoVazio(b.texto));
  }
  criterios = criterios.filter(Boolean);
  if (!criterios.length) return null;

  const comoTestar = partes.find((s) => SECAO_OBJETIVO.test(s.titulo));
  const historia = partes
    .filter(
      (s) => !SECAO_CRITERIOS.test(s.titulo) && !SECAO_FORA.test(s.titulo) && s !== comoTestar,
    )
    .flatMap((s) => s.blocos.map((b) => (b.tipo === 'item' ? `- ${b.texto}` : b.texto)));
  const objetivo = comoTestar
    ? comoTestar.blocos.map((b) => (b.tipo === 'item' ? `- ${b.texto}` : b.texto)).join('\n')
    : [`Verifique a entrega do card "${f.summary}".`, ...historia].join('\n');

  const textoCompleto =
    JSON.stringify(f.description ?? '') + JSON.stringify(f[campoCriterios] ?? '');
  const figma = [...new Set(textoCompleto.match(LINK_FIGMA) ?? [])];
  // Link de frame (com node-id) vira protótipo; link do arquivo inteiro só vira aviso.
  const frames = figma.filter((l) => lerLinkFigma(l)?.no);
  const semFrame = figma.filter((l) => !frames.includes(l));
  const link = site ? `${site.replace(/\/$/, '')}/browse/${card.key}` : card.key;

  // Texto de fora: não deixar um card fechar a seção nem abrir outro cenário.
  const seguro = (t) => t.replace(/^#+\s/gm, '').trim();
  return `<!-- Gerado do Jira (${card.key}) por homolog-agent importar-jira em ${new Date().toISOString().slice(0, 10)}. Edições aqui são sobrescritas na próxima importação: ajuste o card. -->

# ${card.key}: ${seguro(f.summary ?? '')}

Card: ${link}
${semFrame.length ? `\nLink do Figma sem frame: ${semFrame.join(' , ')}\nNo Figma, selecione a tela e use "Copy link to selection" para ela entrar como protótipo.\n` : ''}
## Cenário: ${card.key} ${seguro(f.summary ?? '')}

id: ${card.key.toLowerCase()}

### Objetivo

${seguro(objetivo)}

### Critérios de aceite

${criterios.map((c) => `- ${seguro(c)}`).join('\n')}
${frames.length ? `\n### Protótipo\n\n${frames.map((l, i) => `- Tela ${i + 1} do Figma: ${l}`).join('\n')}\n` : ''}`;
}

// --- API do Jira Cloud -------------------------------------------------------

export function credenciaisJira(env = process.env) {
  const faltando = ['JIRA_EMAIL', 'JIRA_API_TOKEN'].filter((n) => !env[n]);
  if (faltando.length)
    throw new Error(
      `Defina ${faltando.join(' e ')} (crie o token em https://id.atlassian.com/manage-profile/security/api-tokens).`,
    );
  return { email: env.JIRA_EMAIL, token: env.JIRA_API_TOKEN };
}

/** Busca os cards da JQL, paginando, até MAX_CARDS. */
export async function buscarCards({ site, email, token, jql, campos, fetch = globalThis.fetch }) {
  const cards = [];
  let proxima;
  const autorizacao = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  do {
    const url = new URL('/rest/api/3/search/jql', site);
    url.searchParams.set('jql', jql);
    url.searchParams.set('fields', campos.join(','));
    url.searchParams.set('maxResults', '50');
    if (proxima) url.searchParams.set('nextPageToken', proxima);
    const resposta = await fetch(url, {
      headers: { Authorization: autorizacao, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (resposta.status === 401 || resposta.status === 403)
      throw new Error(
        'O Jira recusou o acesso: confira JIRA_EMAIL, JIRA_API_TOKEN e a permissão no projeto.',
      );
    if (!resposta.ok) {
      const detalhe = await resposta.text().catch(() => '');
      throw new Error(`Busca no Jira falhou (${resposta.status}): ${detalhe.slice(0, 300)}`);
    }
    const corpo = await resposta.json();
    cards.push(...(corpo.issues ?? []));
    proxima = corpo.isLast === false ? corpo.nextPageToken : undefined;
  } while (proxima && cards.length < MAX_CARDS);
  return cards.slice(0, MAX_CARDS);
}

/** Busca os cards e grava uma spec por card. Devolve o que gravou e o que pulou. */
export async function importarJira({ jira, jql, pasta, env = process.env, fetch }) {
  const { email, token } = credenciaisJira(env);
  const campos = ['summary', 'description', ...(jira.campoCriterios ? [jira.campoCriterios] : [])];
  const cards = await buscarCards({ site: jira.site, email, token, jql, campos, fetch });
  mkdirSync(pasta, { recursive: true });
  const gravados = [];
  const pulados = [];
  for (const card of cards) {
    const spec = cardEmSpec(card, jira);
    if (!spec) {
      pulados.push(card.key);
      continue;
    }
    const arquivo = path.join(pasta, `${card.key}.md`);
    writeFileSync(arquivo, spec);
    gravados.push(arquivo);
  }
  return { gravados, pulados };
}

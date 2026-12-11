// Protótipo direto do Figma: a spec aponta o link do frame e, na hora do teste,
// baixamos a imagem renderizada e a especificação exata (textos, cores, fontes,
// medidas) pela API REST do Figma, com o token da pessoa (FIGMA_TOKEN).
//
// Endpoints (spec oficial: github.com/figma/rest-api-spec):
//   GET /v1/images/{file_key}?ids=…&format=png&scale=…   → { err, images: { id: url } }
//   GET /v1/files/{file_key}/nodes?ids=…                 → { nodes: { id: { document } } }
// Autenticação: cabeçalho X-Figma-Token. O token nunca vai para log, spec ou relatório.

const API = 'https://api.figma.com';
const LIMITE_IMAGEM = 5 * 1024 * 1024;
const MAX_LINHAS = 250;

/** Extrai a chave do arquivo e o id do frame de um link do Figma, ou `null`. */
export function lerLinkFigma(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !/(^|\.)figma\.com$/.test(url.hostname)) return null;
  const partes = url.pathname.split('/').filter(Boolean);
  if (!['design', 'file', 'proto'].includes(partes[0]) || !partes[1]) return null;
  // Link de branch: /design/:arquivo/branch/:branch/:nome → a chave é a da branch.
  const chave = partes[2] === 'branch' && partes[3] ? partes[3] : partes[1];
  const no = url.searchParams.get('node-id');
  return { chave, no: no ? decodeURIComponent(no).replace(/-/g, ':') : null };
}

export const ehLinkFigma = (texto) => lerLinkFigma(String(texto ?? '').trim()) !== null;

// --- Especificação legível a partir dos nós ---------------------------------

const hex = (c) =>
  `#${[c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;

function corSolida(pinturas) {
  const p = (pinturas ?? []).find((f) => f.type === 'SOLID' && f.visible !== false && f.color);
  if (!p) return null;
  const alfa = (p.color.a ?? 1) * (p.opacity ?? 1);
  return alfa < 1 ? `${hex(p.color)} (${Math.round(alfa * 100)}%)` : hex(p.color);
}

const n = (v) => Math.round(v * 10) / 10;

/** Resume a árvore de um frame em linhas com os valores exatos que importam para UX. */
export function especificacaoDoNo(raiz) {
  const origem = raiz.absoluteBoundingBox ?? { x: 0, y: 0 };
  const linhas = [];
  const caixa = (no) => {
    const b = no.absoluteBoundingBox;
    return b ? `${n(b.width)}×${n(b.height)} em (${n(b.x - origem.x)}, ${n(b.y - origem.y)})` : '';
  };
  const visitar = (no, nivel) => {
    if (no.visible === false || linhas.length >= MAX_LINHAS) return;
    const recuo = '  '.repeat(nivel);
    if (no.type === 'TEXT') {
      const s = no.style ?? {};
      const fonte = [
        s.fontFamily,
        s.fontWeight,
        s.fontSize && `${n(s.fontSize)}px`,
        s.italic && 'itálico',
      ]
        .filter(Boolean)
        .join(' ');
      const texto = String(no.characters ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, 200);
      linhas.push(
        `${recuo}texto "${texto}" · ${fonte}${corSolida(no.fills) ? ` · cor ${corSolida(no.fills)}` : ''}${s.textAlignHorizontal ? ` · alinhado ${s.textAlignHorizontal.toLowerCase()}` : ''} · ${caixa(no)}`,
      );
      return;
    }
    const detalhes = [
      corSolida(no.fills) && `fundo ${corSolida(no.fills)}`,
      corSolida(no.strokes) && `borda ${corSolida(no.strokes)} ${no.strokeWeight ?? 1}px`,
      no.cornerRadius && `raio ${n(no.cornerRadius)}`,
      no.layoutMode &&
        no.layoutMode !== 'NONE' &&
        `auto layout ${no.layoutMode === 'VERTICAL' ? 'vertical' : 'horizontal'}, espaço ${n(no.itemSpacing ?? 0)}, padding ${[no.paddingTop, no.paddingRight, no.paddingBottom, no.paddingLeft].map((v) => n(v ?? 0)).join('/')}`,
    ].filter(Boolean);
    // Grupos sem nada visual próprio só entram como cabeçalho se tiverem filhos.
    if (detalhes.length || no === raiz || no.type === 'INSTANCE' || no.type === 'COMPONENT')
      linhas.push(
        `${recuo}${no.type.toLowerCase()} "${no.name}"${detalhes.length ? ` · ${detalhes.join(' · ')}` : ''} · ${caixa(no)}`,
      );
    for (const filho of no.children ?? []) visitar(filho, nivel + 1);
  };
  visitar(raiz, 0);
  if (linhas.length >= MAX_LINHAS)
    linhas.push('… (frame cortado: aponte um frame menor para mais detalhe)');
  return linhas.join('\n');
}

// --- API ---------------------------------------------------------------------

async function chamar(caminho, token, fetch) {
  const resposta = await fetch(new URL(caminho, API), {
    headers: { 'X-Figma-Token': token },
    signal: AbortSignal.timeout(60_000),
  });
  if (resposta.status === 403 || resposta.status === 401)
    throw new Error('O Figma recusou o acesso: confira o FIGMA_TOKEN e se ele enxerga o arquivo.');
  if (resposta.status === 404) throw new Error('Arquivo do Figma não encontrado: confira o link.');
  if (resposta.status === 429)
    throw new Error('O Figma limitou as chamadas (429): espere um pouco e rode de novo.');
  if (!resposta.ok) throw new Error(`O Figma respondeu ${resposta.status}.`);
  return resposta.json();
}

/**
 * Baixa a tela de um link do Figma: PNG renderizado + especificação dos nós.
 * Devolve { base64, formato, especificacao }.
 */
export async function baixarTelaDoFigma(
  link,
  { token, escala = 1, fetch = globalThis.fetch } = {},
) {
  if (!token)
    throw new Error(
      'Protótipo no Figma pede FIGMA_TOKEN (crie em Figma → Settings → Security → Personal access tokens, com leitura de arquivos).',
    );
  const alvo = lerLinkFigma(link);
  if (!alvo) throw new Error(`Link do Figma inválido: ${link}`);
  if (!alvo.no)
    throw new Error(
      `O link precisa apontar um frame (com node-id): no Figma, selecione a tela e use "Copy link to selection". Link: ${link}`,
    );

  const ids = encodeURIComponent(alvo.no);
  const [imagens, nos] = await Promise.all([
    chamar(`/v1/images/${alvo.chave}?ids=${ids}&format=png&scale=${escala}`, token, fetch),
    chamar(`/v1/files/${alvo.chave}/nodes?ids=${ids}`, token, fetch),
  ]);
  const endereco = imagens.images?.[alvo.no];
  const raiz = nos.nodes?.[alvo.no]?.document;
  if (!endereco || !raiz) throw new Error(`O Figma não achou o frame ${alvo.no} nesse arquivo.`);
  if (!endereco.startsWith('https://'))
    throw new Error('O Figma devolveu um endereço de imagem inesperado.');

  const png = await fetch(endereco, { signal: AbortSignal.timeout(60_000) });
  if (!png.ok) throw new Error(`Não consegui baixar a imagem do Figma (${png.status}).`);
  const buffer = Buffer.from(await png.arrayBuffer());
  if (buffer.length > LIMITE_IMAGEM)
    throw new Error(`A tela do Figma passa de 5 MB: aponte um frame menor (${link}).`);
  return {
    base64: buffer.toString('base64'),
    formato: 'image/png',
    especificacao: especificacaoDoNo(raiz),
  };
}

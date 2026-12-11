// Lê casos de teste de specs em Markdown, para os critérios de aceite morarem
// junto da especificação do produto em vez de num JSON à parte.
//
// Formato (um arquivo pode ter vários cenários):
//
//   # Login                                ← título da spec (opcional)
//
//   ## Cenário: login com sucesso          ← cada "## " é um caso
//   id: login                              ← opcional; o padrão vem do título
//
//   ### Objetivo
//   Faça login com o e-mail "teste@exemplo.com" e a senha {{QA_SENHA}}.
//
//   ### Critérios de aceite
//   - Aparece a mensagem de boas-vindas
//   - Dado que errei a senha, quando clico em Entrar, então vejo um aviso   (Gherkin também serve)
//
//   ### Protótipo
//   - Tela de login: ../prototipo/login.png
//
// Caminhos do protótipo são relativos ao arquivo da spec.
import { ehLinkFigma } from './figma.mjs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SECOES = {
  objetivo: 'objetivo',
  'criterios de aceite': 'criterios',
  'criterios de aceitacao': 'criterios',
  criterios: 'criterios',
  prototipo: 'prototipo',
};

const normalizar = (texto) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const idDoTitulo = (titulo) =>
  normalizar(titulo.replace(/^cen[aá]rio\s*:\s*/i, ''))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Converte o texto de uma spec em casos. `pasta` resolve as imagens do protótipo. */
export function casosDaSpec(texto, pasta, origem = 'spec') {
  const casos = [];
  let caso = null;
  let secao = null;
  let objetivo = [];

  const fechar = () => {
    if (!caso) return;
    caso.objetivo = objetivo.join('\n').trim();
    casos.push(caso);
  };

  for (const [n, linhaBruta] of texto.split(/\r?\n/).entries()) {
    const linha = linhaBruta.trimEnd();
    const onde = `${origem}:${n + 1}`;
    const h2 = linha.match(/^##\s+(.+)$/);
    const h3 = linha.match(/^###\s+(.+)$/);
    if (h2) {
      fechar();
      caso = {
        id: idDoTitulo(h2[1]),
        titulo: h2[1].replace(/^cen[aá]rio\s*:\s*/i, '').trim(),
        criterios: [],
        prototipo: [],
        origem: onde,
      };
      secao = null;
      objetivo = [];
      continue;
    }
    if (!caso) continue; // texto antes do primeiro cenário é contexto da spec
    if (h3) {
      secao = SECOES[normalizar(h3[1])] ?? null;
      continue;
    }
    const id = !secao && linha.match(/^id:\s*(\S+)\s*$/i);
    if (id) {
      caso.id = id[1];
      continue;
    }
    const item = linha.match(/^\s*[-*]\s+(.+)$/);
    if (secao === 'objetivo') objetivo.push(linha);
    else if (secao === 'criterios' && item) caso.criterios.push(item[1].trim());
    else if (secao === 'prototipo' && item) {
      // "- Tela: https://www.figma.com/…" (o ":" do https não separa o nome)
      const partes = item[1].match(/^(.+?):\s*(https:\/\/\S+|\S+)$/);
      if (!partes)
        throw new Error(
          `${onde}: use "- Nome da tela: caminho/da/imagem.png" ou "- Nome da tela: link do Figma"`,
        );
      const alvo = partes[2];
      caso.prototipo.push(
        ehLinkFigma(alvo)
          ? { tela: partes[1].trim(), figma: alvo }
          : { tela: partes[1].trim(), imagem: path.resolve(pasta, alvo) },
      );
    }
  }
  fechar();
  return casos;
}

/** Lê um arquivo .md ou todos os .md de uma pasta e subpastas (em ordem alfabética). */
export function lerSpecs(caminho) {
  let arquivos;
  try {
    arquivos = statSync(caminho).isDirectory()
      ? readdirSync(caminho, { recursive: true })
          .filter((f) => f.toLowerCase().endsWith('.md'))
          .sort()
          .map((f) => path.join(caminho, f))
      : [caminho];
  } catch {
    throw new Error(`Specs não encontradas: ${caminho}`);
  }
  return arquivos.flatMap((arquivo) =>
    casosDaSpec(readFileSync(arquivo, 'utf8'), path.dirname(arquivo), path.basename(arquivo)),
  );
}

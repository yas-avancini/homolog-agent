// Roda os casos no Chromium e grava resultado.json e relatorio.html.
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { renameSync } from 'node:fs';
import { avaliar, descreverPasso, rodarCaso } from './agente.mjs';
import { lerDesignTecnico } from './config.mjs';
import { baixarTelaDoFigma } from './figma.mjs';
import { criarFerramentas, travarNasOrigens } from './navegador.mjs';
import { relatorioHtml } from './relatorio.mjs';
import { capturarErrosTecnicos } from './tecnico.mjs';

const LIMITE_IMAGEM = 5 * 1024 * 1024; // limite da API por imagem

/** Lê as imagens do protótipo do caso (base64) e copia para a pasta do relatório. */
async function carregarPrototipo(caso, saida, figma) {
  const telas = [];
  for (const [i, p] of caso.prototipo.entries()) {
    if (p.figma) {
      const tela = await baixarTelaDoFigma(p.figma, figma);
      const arquivo = `prototipo-${caso.id}-${i + 1}.png`;
      writeFileSync(path.join(saida, arquivo), Buffer.from(tela.base64, 'base64'));
      telas.push({ ...p, ...tela, arquivo });
      continue;
    }
    telas.push(carregarImagem(p, i));
  }
  return telas;

  function carregarImagem(p, i) {
    let tamanho;
    try {
      tamanho = statSync(p.imagem).size;
    } catch {
      throw new Error(`Imagem do protótipo não encontrada: ${p.imagem}`);
    }
    if (tamanho > LIMITE_IMAGEM)
      throw new Error(`${p.imagem} passa de 5 MB: exporte em .jpg ou com resolução menor`);
    const arquivo = `prototipo-${caso.id}-${i + 1}${path.extname(p.imagem).toLowerCase()}`;
    copyFileSync(p.imagem, path.join(saida, arquivo));
    return { ...p, arquivo, base64: readFileSync(p.imagem).toString('base64') };
  }
}

export async function rodarTudo({
  config,
  client,
  segredos,
  saida,
  ver = false,
  video = true,
  log = () => {},
  figma = {},
}) {
  mkdirSync(saida, { recursive: true });
  const origens = new Set([new URL(config.url).origin, ...config.origensPermitidas]);
  const orcamento = { gasto: 0, limite: config.maxCusto };
  const designTecnico = lerDesignTecnico(config.designTecnico);
  const browser = await chromium.launch({ headless: !ver, slowMo: ver ? 400 : 0 });
  const resultados = [];

  try {
    for (const caso of config.casos) {
      if (orcamento.gasto >= orcamento.limite) {
        resultados.push({
          caso: caso.id,
          titulo: caso.titulo,
          criterios: caso.criterios,
          status: 'nao_rodou',
          motivo: 'Teto de custo atingido antes deste caso',
        });
        log(`▶ ${caso.id} … não rodou (teto de custo)`);
        continue;
      }
      const ordem = `${config.casos.indexOf(caso) + 1}/${config.casos.length}`;
      log(
        `\n▶ Cenário ${ordem}: ${caso.titulo ?? caso.id} (${caso.criterios.length} critério${caso.criterios.length > 1 ? 's' : ''})`,
      );
      const inicio = Date.now();
      const tamanho = { width: config.viewport.largura, height: config.viewport.altura };
      const context = await browser.newContext({
        viewport: tamanho,
        // Vídeo do caso inteiro, para assistir depois no relatório (inclusive execuções no CI).
        ...(video ? { recordVideo: { dir: saida, size: tamanho } } : {}),
      });
      await travarNasOrigens(context, origens);
      const page = await context.newPage();
      const capturados = capturarErrosTecnicos(page, segredos);
      let telas = 0;
      const salvarTela = (base64) => {
        telas += 1;
        const nome = `tela-${caso.id}-${telas}.jpg`;
        writeFileSync(path.join(saida, nome), Buffer.from(base64, 'base64'));
        return nome;
      };

      let resultado;
      try {
        const prototipo = await carregarPrototipo(caso, saida, figma);
        await page.goto(config.url);
        const r = await rodarCaso({
          client,
          config,
          caso,
          prototipo,
          designTecnico,
          executar: criarFerramentas(page, config.url, segredos, capturados),
          salvarTela,
          orcamento,
          aoPasso: (passo) => {
            const linha = descreverPasso(passo, caso);
            if (linha) log(linha);
          },
        });
        const final = `final-${caso.id}.jpg`;
        await page
          .screenshot({ path: path.join(saida, final), type: 'jpeg', quality: 70 })
          .catch(() => {});
        r.passos.push({ tipo: 'fim', tela: final });
        const avaliacao = avaliar(caso, r.veredito, capturados, r.interrupcao);
        resultado = {
          caso: caso.id,
          titulo: caso.titulo,
          criterios: caso.criterios,
          objetivo: caso.objetivo,
          status: avaliacao.status,
          avaliacao,
          prototipo: prototipo.map(({ tela, arquivo }) => ({ tela, arquivo })),
          ms: Date.now() - inicio,
          custo: r.custo,
          passos: r.passos,
        };
        for (const [i, c] of avaliacao.funcional.criterios.entries())
          log(`  ${c.atendido ? '✓' : '✗'} ${i + 1}. ${c.criterio}`);
        log(
          `  ${avaliacao.status === 'passou' ? 'passou' : 'FALHOU'} · funcional: ${avaliacao.funcional.status} · ux: ${avaliacao.ux.status} · técnico: ${avaliacao.tecnico.status} · ≈ US$ ${r.custo.toFixed(3)}`,
        );
      } catch (error) {
        resultado = {
          caso: caso.id,
          titulo: caso.titulo,
          criterios: caso.criterios,
          status: 'erro',
          motivo: error.message,
        };
        log(`  ERRO: ${error.message}`);
      } finally {
        await context.close();
        // O Playwright só fecha o arquivo do vídeo quando o contexto fecha.
        const gravado = await page
          .video()
          ?.path()
          .catch(() => null);
        if (gravado) {
          const nome = `video-${caso.id}.webm`;
          renameSync(gravado, path.join(saida, nome));
          resultado.video = nome;
        }
        resultados.push(resultado);
      }
    }
  } finally {
    await browser.close();
  }

  return { resultados, gasto: orcamento.gasto };
}

export function gravarRelatorio(saida, resultados, marca, logoSrc) {
  writeFileSync(path.join(saida, 'resultado.json'), JSON.stringify(resultados, null, 2));
  const arquivo = path.join(saida, 'relatorio.html');
  writeFileSync(arquivo, relatorioHtml(resultados, marca, logoSrc));
  return arquivo;
}

// Relatório em .docx: abre no Word e, subindo no Drive, vira Google Doc.
// Leva o mesmo conteúdo do HTML, com protótipo e prints embutidos. Vídeo não
// toca dentro de documento, então vira link para o arquivo na mesma pasta.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROTULO_CRITERIO, resumoDosCenarios } from './resumo.mjs';
import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const LARGURA_MAX = 600; // px, cabe na página A4 com margem
const MAX_PRINTS = 3; // prints do agente por caso; o resto fica no HTML

const ROTULOS = {
  atende: '✅ Atende',
  nao_atende: '❌ Não atende',
  conforme: '✅ Conforme o protótipo',
  ressalvas: '🟡 Conforme, com detalhes',
  divergente: '❌ Diverge do protótipo',
  incompleta: '⚠️ Revisão incompleta',
  sem_prototipo: '— Sem protótipo',
  sem_erros: '✅ Sem erros',
  com_erros: '❌ Com erros',
};
const RESULTADO_DESIGN = {
  atendido: '✅ atendido',
  nao_atendido: '❌ não atendido',
  nao_verificavel: '➖ não verificável',
};

/** Largura e altura de um PNG ou JPEG, lendo só o cabeçalho. */
export function tamanhoDaImagem(buffer) {
  if (buffer.readUInt32BE(0) === 0x89504e47)
    return { tipo: 'png', largura: buffer.readUInt32BE(16), altura: buffer.readUInt32BE(20) };
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let i = 2;
    while (i < buffer.length) {
      if (buffer[i] !== 0xff) return null;
      const marcador = buffer[i + 1];
      // SOF0..SOF15, menos DHT (C4), JPG (C8) e DAC (CC), guardam o tamanho
      if (marcador >= 0xc0 && marcador <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marcador))
        return {
          tipo: 'jpg',
          altura: buffer.readUInt16BE(i + 5),
          largura: buffer.readUInt16BE(i + 7),
        };
      i += 2 + buffer.readUInt16BE(i + 2);
    }
  }
  return null;
}

function imagem(arquivo, larguraMax = LARGURA_MAX) {
  if (!existsSync(arquivo)) return null;
  const data = readFileSync(arquivo);
  const t = tamanhoDaImagem(data);
  if (!t) return null;
  const escala = Math.min(1, larguraMax / t.largura);
  return new ImageRun({
    type: t.tipo,
    data,
    transformation: {
      width: Math.round(t.largura * escala),
      height: Math.round(t.altura * escala),
    },
  });
}

const texto = (t, opcoes = {}) => new TextRun({ text: String(t ?? ''), ...opcoes });
const paragrafo = (filhos, opcoes = {}) =>
  new Paragraph({
    children: [filhos].flat().map((f) => (typeof f === 'string' ? texto(f) : f)),
    ...opcoes,
  });
const titulo = (t, heading) =>
  new Paragraph({ text: t, heading, spacing: { before: 240, after: 80 } });
const item = (filhos) => paragrafo(filhos, { bullet: { level: 0 } });
const nota = (t, extra = {}) => texto(t, { color: '6B7280', size: 18, ...extra });

function tabela(cabecalho, linhas, cor) {
  const celula = (t, destaque) =>
    new TableCell({
      children: [paragrafo(texto(t, destaque ? { bold: true, color: 'FFFFFF' } : { size: 18 }))],
      shading: destaque ? { type: ShadingType.CLEAR, fill: cor, color: 'auto' } : undefined,
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: cabecalho.map((c) => celula(c, true)) }),
      ...linhas.map((l) => new TableRow({ children: l.map((c) => celula(c)) })),
    ],
  });
}

function blocosDoResumo(resultados, cor, linkDoVideo) {
  const linhas = [];
  for (const c of resumoDosCenarios(resultados)) {
    const video = c.video
      ? new ExternalHyperlink({
          link: linkDoVideo(c.video),
          children: [texto('▶ Assistir', { style: 'Hyperlink' })],
        })
      : nota('sem vídeo');
    linhas.push(
      new TableRow({
        children: [
          new TableCell({
            children: [paragrafo(texto(c.titulo, { bold: true }))],
            shading: { type: ShadingType.CLEAR, fill: 'F6F7F9', color: 'auto' },
          }),
          new TableCell({
            children: [
              paragrafo(texto(`${c.aprovado ? '✅' : '❌'} ${c.situacao}`, { bold: true })),
              ...(c.motivos.length ? [paragrafo(nota(c.motivos.join(' · ')))] : []),
            ],
            shading: { type: ShadingType.CLEAR, fill: 'F6F7F9', color: 'auto' },
          }),
          new TableCell({
            children: [paragrafo(video)],
            shading: { type: ShadingType.CLEAR, fill: 'F6F7F9', color: 'auto' },
          }),
        ],
      }),
    );
    c.criterios.forEach((k, i) =>
      linhas.push(
        new TableRow({
          children: [
            new TableCell({
              children: [
                paragrafo(texto(`${i + 1}. ${k.texto}`, { size: 18 }), { indent: { left: 240 } }),
              ],
            }),
            new TableCell({
              children: [paragrafo(texto(ROTULO_CRITERIO[k.situacao], { size: 18 }))],
            }),
            new TableCell({ children: [paragrafo(nota(k.evidencia))] }),
          ],
        }),
      ),
    );
  }
  const cabecalho = ['Cenário / critério de aceite', 'Resultado', 'Vídeo / evidência'].map(
    (t) =>
      new TableCell({
        children: [paragrafo(texto(t, { bold: true, color: 'FFFFFF' }))],
        shading: { type: ShadingType.CLEAR, fill: cor, color: 'auto' },
      }),
  );
  return [
    titulo('Resumo por cenário e critério de aceite', HeadingLevel.HEADING_1),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ tableHeader: true, children: cabecalho }), ...linhas],
    }),
  ];
}

function blocosDoCaso(r, saida, cor, linkDoVideo) {
  const icone = { passou: '✅', falhou: '❌' }[r.status] ?? '⚠️';
  const blocos = [titulo(`${icone} ${r.titulo ?? r.caso}`, HeadingLevel.HEADING_1)];
  if (!r.avaliacao) {
    blocos.push(paragrafo(r.motivo ?? ''));
    return blocos;
  }
  const a = r.avaliacao;
  blocos.push(
    paragrafo(a.resumo),
    paragrafo([nota('Roteiro do teste (da spec): ', { bold: true }), nota(r.objetivo)]),
    paragrafo([
      texto(`Funcional: ${ROTULOS[a.funcional.status]}`, { bold: true }),
      texto('   ·   '),
      texto(`UX: ${ROTULOS[a.ux.status]}`, { bold: true }),
      texto('   ·   '),
      texto(`Técnico: ${ROTULOS[a.tecnico.status]}`, { bold: true }),
    ]),
  );

  blocos.push(titulo('Critérios de aceite', HeadingLevel.HEADING_2));
  for (const c of a.funcional.criterios)
    blocos.push(
      item([texto(`${c.atendido ? '✅' : '❌'} ${c.criterio}`), nota(c.evidencia, { break: 1 })]),
    );
  if (!a.funcional.criterios.length) blocos.push(paragrafo('Nenhum critério verificado.'));

  blocos.push(titulo('UX contra o protótipo', HeadingLevel.HEADING_2));
  if (a.ux.status === 'sem_prototipo') blocos.push(paragrafo(nota('Caso sem protótipo.')));
  else {
    blocos.push(
      paragrafo(nota(`Telas revisadas: ${a.ux.telas_revisadas.join(', ') || 'nenhuma'}`)),
    );
    if (a.ux.divergencias.length)
      blocos.push(
        tabela(
          ['Severidade', 'Tela', 'Elemento', 'Protótipo', 'Implementado'],
          a.ux.divergencias.map((d) => [
            d.severidade,
            d.tela,
            d.elemento,
            d.prototipo,
            d.implementado,
          ]),
          cor,
        ),
      );
    else blocos.push(paragrafo('Nenhuma divergência.'));
    for (const p of r.prototipo ?? []) {
      const img = imagem(path.join(saida, p.arquivo), 290);
      if (img) blocos.push(paragrafo(nota(`Protótipo: ${p.tela}`)), paragrafo(img));
    }
  }

  blocos.push(titulo('Técnico', HeadingLevel.HEADING_2));
  if (a.tecnico.design.length) {
    blocos.push(paragrafo(texto('Design doc técnico', { bold: true })));
    blocos.push(
      tabela(
        ['Resultado', 'Requisito', 'Evidência'],
        a.tecnico.design.map((d) => [
          RESULTADO_DESIGN[d.resultado] ?? d.resultado,
          d.requisito,
          d.evidencia,
        ]),
        cor,
      ),
    );
  }
  const erros = [
    ...a.tecnico.observados.map((t) => `Visto na tela: ${t}`),
    ...a.tecnico.erros.map((e) => `❌ ${e.tipo}: ${e.detalhe}`),
    ...a.tecnico.avisos.map((e) => `⚠️ ${e.tipo}: ${e.detalhe}`),
  ];
  blocos.push(paragrafo(texto('Erros', { bold: true }), { spacing: { before: 160 } }));
  if (erros.length) erros.forEach((e) => blocos.push(item(e)));
  else blocos.push(paragrafo('Nenhum erro capturado.'));

  blocos.push(titulo('Evidências', HeadingLevel.HEADING_2));
  if (r.video) {
    const link = linkDoVideo(r.video);
    blocos.push(
      paragrafo([
        texto('Vídeo do teste: '),
        new ExternalHyperlink({ link, children: [texto(r.video, { style: 'Hyperlink' })] }),
        nota(link === r.video ? '  (arquivo na mesma pasta deste relatório)' : ''),
      ]),
    );
  }
  const prints = r.passos.filter((p) => p.tela).slice(-MAX_PRINTS);
  for (const p of prints) {
    const img = imagem(path.join(saida, p.tela));
    if (img)
      blocos.push(
        paragrafo(nota(p.tipo === 'fim' ? 'Tela final' : `Print do agente (${p.tela})`)),
        paragrafo(img),
      );
  }

  blocos.push(titulo('Passo a passo do agente', HeadingLevel.HEADING_3));
  for (const p of r.passos.filter((p) => p.tipo === 'ferramenta'))
    blocos.push(
      item(
        `${p.erro ? '✗' : '→'} ${p.nome}${p.nome === 'concluir_teste' ? '' : ` ${JSON.stringify(p.entrada ?? {}).slice(0, 100)}`}`,
      ),
    );
  blocos.push(paragrafo(nota(`${(r.ms / 1000).toFixed(0)} s · ≈ US$ ${r.custo.toFixed(3)}`)));
  return blocos;
}

/**
 * Gera o relatorio.docx na pasta da execução. `logo` é o arquivo .png/.jpg da
 * marca (SVG fica de fora). `linkDoVideo` troca o nome do vídeo por um endereço,
 * para quando os vídeos forem publicados em outro lugar.
 */
export async function gravarDocx(
  saida,
  resultados,
  marca,
  { logo, linkDoVideo = (v) => v, detalhes = false } = {},
) {
  const cor = marca.cor.replace('#', '').toUpperCase();
  const aprovados = resultados.filter((r) => r.status === 'passou').length;
  const capa = [];
  const imgLogo = logo && imagem(logo, 160);
  if (imgLogo) capa.push(paragrafo(imgLogo));
  capa.push(
    new Paragraph({
      children: [texto(marca.nome, { bold: true, size: 40, color: cor })],
      spacing: { after: 120 },
    }),
    paragrafo(nota(new Date().toLocaleString('pt-BR'))),
    paragrafo(texto(`${aprovados}/${resultados.length} cenários aprovados`, { bold: true }), {
      alignment: AlignmentType.LEFT,
      spacing: { after: 240 },
    }),
  );

  const doc = new Document({
    creator: marca.nome,
    title: marca.nome,
    styles: { default: { document: { run: { font: 'Arial', size: 21 } } } },
    sections: [
      {
        children: [
          ...capa,
          ...blocosDoResumo(resultados, cor, linkDoVideo),
          ...(detalhes ? resultados.flatMap((r) => blocosDoCaso(r, saida, cor, linkDoVideo)) : []),
        ],
      },
    ],
  });
  const arquivo = path.join(saida, 'relatorio.docx');
  writeFileSync(arquivo, await Packer.toBuffer(doc));
  return arquivo;
}

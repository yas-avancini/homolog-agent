// Relatório HTML autocontido, com a marca do cliente.
import { ROTULO_CRITERIO, resumoDosCenarios } from './resumo.mjs';

export const escapar = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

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

function resumoHtml(resultados) {
  const linhas = resumoDosCenarios(resultados)
    .map((c) => {
      const video = c.video
        ? `<button type="button" data-abrir="video-${escapar(c.id)}">▶ Assistir</button>`
        : '<span class="nota">sem vídeo</span>';
      const cabeca = `<tr class="cenario"><td>${escapar(c.titulo)}<div><button type="button" class="link" data-abrir="detalhe-${escapar(c.id)}">Ver detalhes</button></div></td><td><b>${c.aprovado ? '✅' : '❌'} ${escapar(c.situacao)}</b>${c.motivos.length ? `<div class="nota">${escapar(c.motivos.join(' · '))}</div>` : ''}</td><td>${video}</td></tr>`;
      const criterios = c.criterios
        .map(
          (k, i) =>
            `<tr><td class="criterio">${i + 1}. ${escapar(k.texto)}</td><td>${ROTULO_CRITERIO[k.situacao]}</td><td class="nota">${escapar(k.evidencia)}</td></tr>`,
        )
        .join('');
      return cabeca + criterios;
    })
    .join('');
  return `<section><h2>Resumo por cenário e critério de aceite</h2><table class="resumo"><tr><th>Cenário / critério</th><th>Resultado</th><th>Vídeo / evidência</th></tr>${linhas}</table></section>`;
}

/** Pop-ups: detalhe e vídeo de cada cenário, fora da página. */
function popupsHtml(resultados) {
  return resultados
    .map((r) => {
      const id = escapar(r.caso);
      const detalhe = `<dialog id="detalhe-${id}"><div class="janela"><button type="button" class="fechar" aria-label="Fechar">✕</button>${casoHtml(r)}</div></dialog>`;
      const video = r.video
        ? `<dialog id="video-${id}"><div class="janela"><button type="button" class="fechar" aria-label="Fechar">✕</button><h2>${escapar(r.titulo ?? r.caso)}</h2><video src="${escapar(r.video)}" controls preload="metadata"></video></div></dialog>`
        : '';
      return detalhe + video;
    })
    .join('');
}

function passoHtml(p, i) {
  if (p.tipo === 'modelo')
    return `<li class="modelo"><b>${i + 1}. Modelo</b> · ${(p.ms / 1000).toFixed(1)} s → ${escapar(p.pediu.join(', ') || 'texto')}${p.texto ? `<div class="nota">${escapar(p.texto)}</div>` : ''}</li>`;
  if (p.tipo === 'criterio')
    return `<li class="modelo"><b>Critério ${p.numero}</b> · ${escapar({ testando: 'testando', atendido: 'atendido', nao_atendido: 'não atendido' }[p.situacao] ?? p.situacao)}${p.nota ? ` · ${escapar(p.nota)}` : ''}</li>`;
  if (p.tipo === 'ferramenta')
    return `<li class="ferramenta${p.erro ? ' erro' : ''}"><details><summary><b>${i + 1}. ${escapar(p.nome)}</b> ${escapar(JSON.stringify(p.entrada).slice(0, 160))} · ${p.ms} ms</summary>${p.tela ? `<img src="${escapar(p.tela)}">` : `<pre>${escapar(p.resultado ?? '')}</pre>`}</details></li>`;
  return `<li class="fim"><b>Tela final</b><br><img src="${escapar(p.tela)}"></li>`;
}

function casoHtml(r) {
  if (!r.avaliacao)
    return `<section id="caso-${escapar(r.caso)}"><h2>⚠️ ${escapar(r.titulo ?? r.caso)}</h2><p>${escapar(r.motivo)}</p></section>`;
  const a = r.avaliacao;
  const criterios = a.funcional.criterios
    .map(
      (c) =>
        `<li>${c.atendido ? '✅' : '❌'} ${escapar(c.criterio)}<div class="nota">${escapar(c.evidencia)}</div></li>`,
    )
    .join('');
  const divergencias = a.ux.divergencias
    .map(
      (d) =>
        `<tr><td><span class="sev ${escapar(d.severidade)}">${escapar(d.severidade)}</span></td><td>${escapar(d.tela)}</td><td>${escapar(d.elemento)}</td><td>${escapar(d.prototipo)}</td><td>${escapar(d.implementado)}</td></tr>`,
    )
    .join('');
  const prototipos = (r.prototipo ?? [])
    .map(
      (p) =>
        `<figure><img src="${escapar(p.arquivo)}"><figcaption>Protótipo: ${escapar(p.tela)}</figcaption></figure>`,
    )
    .join('');
  const design = a.tecnico.design
    .map(
      (d) =>
        `<tr><td>${{ atendido: '✅', nao_atendido: '❌', nao_verificavel: '➖' }[d.resultado] ?? ''} ${escapar(d.resultado.replace('_', ' '))}</td><td>${escapar(d.requisito)}</td><td>${escapar(d.evidencia)}</td></tr>`,
    )
    .join('');
  const tecnicos = [
    ...a.tecnico.observados.map((t) => `<li>👁 ${escapar(t)}</li>`),
    ...a.tecnico.erros.map((e) => `<li>❌ <b>${escapar(e.tipo)}</b> ${escapar(e.detalhe)}</li>`),
    ...a.tecnico.avisos.map(
      (e) => `<li class="nota">⚠️ <b>${escapar(e.tipo)}</b> ${escapar(e.detalhe)}</li>`,
    ),
  ].join('');

  return `<section id="caso-${escapar(r.caso)}"><h2>${r.status === 'passou' ? '✅' : '❌'} ${escapar(r.titulo ?? r.caso)}</h2>
<p>${escapar(a.resumo)}</p>
<p class="nota"><b>Roteiro do teste (da spec):</b> ${escapar(r.objetivo)}</p>
<div class="placar"><span>Funcional: ${ROTULOS[a.funcional.status]}</span><span>UX: ${ROTULOS[a.ux.status]}</span><span>Técnico: ${ROTULOS[a.tecnico.status]}</span></div>
<h3>Critérios de aceite</h3><ul>${criterios || '<li>nenhum verificado</li>'}</ul>
<h3>UX contra o protótipo</h3>${
    a.ux.status === 'sem_prototipo'
      ? '<p class="nota">Caso sem protótipo.</p>'
      : `<p class="nota">Telas revisadas: ${escapar(a.ux.telas_revisadas.join(', ') || 'nenhuma')}</p>${divergencias ? `<table><tr><th>Severidade</th><th>Tela</th><th>Elemento</th><th>Protótipo</th><th>Implementado</th></tr>${divergencias}</table>` : '<p>Nenhuma divergência.</p>'}<div class="prototipos">${prototipos}</div>`
  }
<h3>Técnico</h3>${design ? `<h4>Design doc técnico</h4><table><tr><th>Resultado</th><th>Requisito</th><th>Evidência</th></tr>${design}</table>` : ''}<h4>Erros</h4><ul>${tecnicos || '<li>Nenhum erro capturado.</li>'}</ul>
<p class="nota">${(r.ms / 1000).toFixed(0)} s · ≈ US$ ${r.custo.toFixed(3)}</p>
<details><summary>Passo a passo do agente</summary><ol class="fluxo">${r.passos.map(passoHtml).join('')}</ol></details></section>`;
}

/** `marca.cor` já vem validada como hex; `logoSrc` é data: URI ou https. */
/** A página é só a tabela; detalhe e vídeo de cada cenário abrem em pop-up. */
export function relatorioHtml(resultados, marca, logoSrc) {
  const aprovados = resultados.filter((r) => r.status === 'passou').length;
  return `<!doctype html><meta charset="utf-8"><title>${escapar(marca.nome)}</title>
<style>body{font:14px system-ui;max-width:1080px;margin:24px auto;padding:0 16px;color:#1f2430}
header{display:flex;align-items:center;gap:12px;border-bottom:3px solid ${marca.cor};padding-bottom:12px}
header img{max-height:40px}h1{margin:0;color:${marca.cor}}
section{border:1px solid #e3e5ea;border-radius:10px;padding:16px;margin:16px 0}
.placar{display:flex;gap:12px;flex-wrap:wrap}.placar span{background:#f6f7f9;border-radius:6px;padding:6px 10px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #e3e5ea;padding:6px;text-align:left;vertical-align:top}
.sev{border-radius:4px;padding:2px 6px;font-size:12px}.alta{background:#fde2e1}.media{background:#fef3c7}.baixa{background:#e5e7eb}
.fluxo{list-style:none;padding-left:10px;border-left:2px solid #e3e5ea}.fluxo li{margin:6px 0}
.modelo b{color:${marca.cor}}.ferramenta b{color:#1e8a4c}.erro b{color:#c0392b}
.nota{color:#6b7280;font-size:13px}pre{background:#f6f7f9;padding:8px;white-space:pre-wrap;max-height:260px;overflow:auto}
.prototipos{display:flex;gap:12px;flex-wrap:wrap}figure{margin:0;max-width:48%}
video{width:100%;border-radius:6px;background:#000}
.resumo .cenario td{background:#f6f7f9;font-weight:600}.resumo .criterio{padding-left:22px}
button{font:inherit;cursor:pointer;border:1px solid ${marca.cor};color:${marca.cor};background:#fff;border-radius:6px;padding:4px 10px}
button.link{border:0;padding:0;margin-top:4px;font-weight:400;text-decoration:underline;background:none}
dialog{border:0;border-radius:12px;padding:0;width:min(1000px,92vw);max-height:90vh}dialog::backdrop{background:rgba(15,18,25,.55)}
.janela{padding:8px 20px 20px;position:relative}.janela section{border:0;padding:0}
.fechar{position:sticky;top:8px;float:right;border:0;font-size:18px;background:#f6f7f9;color:#1f2430}
img{max-width:100%;border:1px solid #e3e5ea;border-radius:6px;margin-top:6px}</style>
<header>${logoSrc ? `<img src="${escapar(logoSrc)}" alt="">` : ''}<h1>${escapar(marca.nome)}</h1></header>
<p>${aprovados}/${resultados.length} cenários aprovados</p>
${resumoHtml(resultados)}
${popupsHtml(resultados)}
<script>
document.addEventListener('click', (e) => {
  const abrir = e.target.closest('[data-abrir]');
  if (abrir) return document.getElementById(abrir.dataset.abrir)?.showModal();
  const janela = e.target.closest('dialog');
  // fecha no ✕ ou clicando fora da janela
  if (janela && (e.target === janela || e.target.closest('.fechar'))) janela.close();
});
document.querySelectorAll('dialog').forEach((d) =>
  d.addEventListener('close', () => d.querySelectorAll('video').forEach((v) => v.pause())),
);
</script>`;
}

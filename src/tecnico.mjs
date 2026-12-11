// O que acontece no navegador, capturado direto, sem depender do modelo:
//   - erros: exceções de JavaScript, console.error, requisições que falharam e respostas 5xx;
//   - avisos: respostas 4xx (um 401 pode ser o comportamento esperado do teste);
//   - rede: as chamadas da página (documento, fetch, XHR), que o agente consulta com
//     ver_rede para validar o fluxo contra o design doc técnico.
// Tudo passa por `ocultar`, para nenhum segredo digitado ir para o modelo ou o relatório.
import { ocultar } from './segredos.mjs';

const LIMITE_ERROS = 50;
const LIMITE_REDE = 200;
const LIMITE_CORPO = 1_000;
const TIPOS_REDE = new Set(['document', 'fetch', 'xhr']);

const trecho = (texto, segredos) => {
  const limpo = ocultar(texto, segredos);
  return limpo.length > LIMITE_CORPO ? `${limpo.slice(0, LIMITE_CORPO)}…` : limpo;
};

export function capturarErrosTecnicos(page, segredos = new Map()) {
  const erros = [];
  const avisos = [];
  const rede = [];
  const anotar = (lista, tipo, detalhe) => {
    if (lista.length < LIMITE_ERROS)
      lista.push({ tipo, detalhe: trecho(detalhe, segredos).slice(0, 500) });
  };
  const caminho = (url) => {
    const u = new URL(url);
    return ocultar(`${u.origin}${u.pathname}${u.search}`, segredos);
  };

  const inicios = new WeakMap();
  page.on('request', (req) => inicios.set(req, Date.now()));
  page.on('pageerror', (error) => anotar(erros, 'exceção JavaScript', error.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // "Failed to load resource" é o Chromium repetindo um status HTTP que já anotamos
    // pela resposta (5xx erro, 4xx aviso); contar de novo transformaria um 401 esperado em erro.
    if (/^Failed to load resource\b/.test(msg.text())) return;
    anotar(erros, 'console.error', msg.text());
  });
  page.on('requestfailed', (req) => {
    const motivo = req.failure()?.errorText ?? '';
    // Bloqueio nosso (origem não liberada) não é erro da aplicação.
    if (motivo.includes('ERR_BLOCKED_BY_CLIENT')) return;
    // Cancelada pelo próprio navegador (a página navegou ou abortou o fetch): não é falha.
    if (motivo.includes('ERR_ABORTED')) return;
    anotar(erros, 'requisição falhou', `${req.method()} ${caminho(req.url())} · ${motivo}`);
  });
  page.on('response', async (res) => {
    const req = res.request();
    const status = res.status();
    const linha = `${req.method()} ${caminho(res.url())}`;
    if (status >= 500) anotar(erros, `HTTP ${status}`, linha);
    else if (status >= 400) anotar(avisos, `HTTP ${status}`, linha);

    if (!TIPOS_REDE.has(req.resourceType()) || rede.length >= LIMITE_REDE) return;
    const registro = {
      metodo: req.method(),
      url: caminho(res.url()),
      status,
      ms: inicios.has(req) ? Date.now() - inicios.get(req) : null,
    };
    rede.push(registro);
    const corpoPedido = req.postData();
    if (corpoPedido) registro.corpoPedido = trecho(corpoPedido, segredos);
    if ((res.headers()['content-type'] ?? '').includes('json')) {
      registro.corpoResposta = await res
        .text()
        .then((t) => trecho(t, segredos))
        .catch(() => undefined);
    }
  });

  return { erros, avisos, rede };
}

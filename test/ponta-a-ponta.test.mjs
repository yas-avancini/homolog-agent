// Roda o fluxo inteiro (Chromium de verdade + app de exemplo) com um modelo
// falso, que segue um roteiro. Não chama a API nem gasta nada.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lerConfig } from '../src/config.mjs';
import { gravarRelatorio, rodarTudo } from '../src/rodar.mjs';
import { carregarSegredos } from '../src/segredos.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SENHA = 'senha-de-teste-9f2';
const PORTA = 3917;
let servidor;

beforeAll(async () => {
  servidor = spawn(process.execPath, [path.join(raiz, 'exemplo/servidor.mjs')], {
    env: { ...process.env, QA_SENHA: SENHA, PORT: String(PORTA) },
  });
  await new Promise((ok) => servidor.stdout.once('data', ok));
});
afterAll(() => servidor?.kill());

const uso = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};
const pede = (...ferramentas) => ({
  model: 'claude-opus-5-5',
  stop_reason: 'tool_use',
  usage: uso,
  content: ferramentas.map(([name, input], i) => ({
    type: 'tool_use',
    id: `t${Math.random()}${i}`,
    name,
    input,
  })),
});

function modeloFalso(roteiro) {
  const pedidos = [];
  const create = async (params) => {
    pedidos.push(structuredClone(params));
    return roteiro.shift();
  };
  return { pedidos, messages: { create }, beta: { messages: { create } } };
}

describe('ponta a ponta com o app de exemplo', () => {
  it(
    'faz login, revisa a tela e junta as três avaliações sem vazar a senha',
    { timeout: 60_000 },
    async () => {
      const config = lerConfig(path.join(raiz, 'exemplo/homolog.config.json'));
      config.url = `http://127.0.0.1:${PORTA}/`;
      config.casos = config.casos.filter((c) => c.id === 'login');

      const client = modeloFalso([
        pede(
          ['criterio', { numero: 1, situacao: 'testando' }],
          ['digitar', { campo: 'E-mail', texto: 'teste@exemplo.com' }],
          ['digitar', { campo: 'Senha', texto: '{{QA_SENHA}}' }],
          ['ver_tela', {}],
          ['clicar', { papel: 'button', nome: 'Entrar' }],
        ),
        pede(
          ['criterio', { numero: 9, situacao: 'testando' }],
          ['criterio', { numero: 1, situacao: 'atendido', nota: 'apareceu Bem-vindo' }],
          ['esperar', { texto: 'Bem-vindo' }],
          ['ler_pagina', {}],
          ['ver_rede', { filtro: '/api/' }],
          ['estilo', { texto: 'Bem-vindo' }],
        ),
        pede([
          'concluir_teste',
          {
            funcional: {
              criterios: [
                { criterio: 'Boas-vindas', atendido: true, evidencia: 'Bem-vindo, Teste!' },
                { criterio: 'Sair', atendido: true, evidencia: 'link Sair' },
              ],
            },
            ux: {
              telas_revisadas: ['Tela de login'],
              divergencias: [
                {
                  tela: 'Tela de login',
                  elemento: 'botão',
                  prototipo: 'roxo, "Acessar conta"',
                  implementado: 'verde, "Entrar"',
                  severidade: 'media',
                },
              ],
            },
            tecnico: {
              observados: [],
              design: [
                {
                  requisito: 'GET /api/avisos responde 200',
                  resultado: 'nao_atendido',
                  evidencia: '500',
                },
              ],
            },
            resumo: 'Login funciona; botão fora do protótipo; avisos com erro.',
          },
        ]),
      ]);

      const saida = mkdtempSync(path.join(tmpdir(), 'homolog-agent-teste-'));
      const linhas = [];
      const { resultados } = await rodarTudo({
        config,
        client,
        segredos: carregarSegredos(['QA_SENHA'], { QA_SENHA: SENHA }),
        saida,
        log: (l) => linhas.push(l),
      });
      const [r] = resultados;
      const relatorio = readFileSync(gravarRelatorio(saida, resultados, config.marca), 'utf8');
      // a página é a tabela; detalhe e vídeo de cada cenário ficam em pop-up
      expect(relatorio).toContain('data-abrir="detalhe-login"');
      expect(relatorio).toContain('data-abrir="video-login"');
      expect(relatorio).toMatch(
        /<dialog id="detalhe-login">[\s\S]*Passo a passo do agente[\s\S]*<\/dialog>/,
      );

      expect(r.status).toBe('falhou');
      expect(r.avaliacao.funcional.status).toBe('atende');
      expect(r.avaliacao.ux.status).toBe('divergente');
      expect(r.avaliacao.tecnico.status).toBe('com_erros');
      // erros capturados direto do navegador, sem depender do modelo
      expect(r.avaliacao.tecnico.erros.map((e) => e.tipo)).toEqual(
        expect.arrayContaining(['HTTP 500', 'console.error']),
      );
      // sem falso positivo: o fetch do login cancelado pela navegação e o eco
      // "Failed to load resource" do Chromium não contam como erro
      const detalhes = r.avaliacao.tecnico.erros.map((e) => e.detalhe).join('\n');
      expect(detalhes).not.toMatch(/ERR_ABORTED|Failed to load resource/);
      expect(r.avaliacao.tecnico.erros.map((e) => e.tipo).sort()).toEqual([
        'HTTP 500',
        'console.error',
      ]);

      // a senha chegou no app (o login passou) …
      const resultadosDeFerramenta = client.pedidos
        .flatMap((p) => p.messages)
        .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .filter((b) => b.type === 'tool_result');
      const textos = resultadosDeFerramenta
        .map((b) => (typeof b.content === 'string' ? b.content : ''))
        .join('\n');
      expect(textos).toContain('"Bem-vindo" apareceu');
      // … mas nunca foi para o modelo nem para o relatório
      expect(JSON.stringify(client.pedidos)).not.toContain(SENHA);
      expect(readFileSync(path.join(saida, 'resultado.json'), 'utf8')).not.toContain(SENHA);
      expect(relatorio).not.toContain(SENHA);
      expect(relatorio).toContain('Diverge do protótipo');
      // dá para assistir: passos ao vivo no log e vídeo do caso no relatório
      expect(linhas).toEqual(
        expect.arrayContaining([
          '\n▶ Cenário 1/1: login com sucesso (2 critérios)',
          '  ◆ Critério 1/2: Depois do login aparece a mensagem de boas-vindas com o nome do usuário',
          '    ✓ Critério 1 atendido: apareceu Bem-vindo',
          '    → digitar "Senha" "{{QA_SENHA}}"',
          '    ✓ concluiu o teste',
          '  ✓ 1. Boas-vindas',
        ]),
      );
      // número de critério fora da lista volta como erro para o modelo e não aparece no log
      expect(linhas.join('\n')).not.toContain('Critério 9');
      expect(JSON.stringify(client.pedidos[2].messages)).toContain('Use um número de 1 a 2');
      expect(linhas.join('\n')).not.toContain(SENHA);
      expect(r.video).toBe('video-login.webm');
      expect(statSync(path.join(saida, r.video)).size).toBeGreaterThan(1000);
      expect(relatorio).toMatch(/<dialog id="video-login">[\s\S]*<video src="video-login.webm"/);
      // resumo no topo: cenário, critérios aprovados e link do vídeo
      expect(relatorio).toContain('Resumo por cenário e critério de aceite');
      expect(relatorio).toContain('✅ Aprovado');
      // a rede mostra o login com a senha mascarada, para validar contra o design doc
      expect(textos).toMatch(/POST http:\/\/127\.0\.0\.1:\d+\/api\/login → 204/);
      expect(textos).toContain('{{QA_SENHA}}');
      // estilo calculado, para comparar com os valores exatos do Figma
      expect(textos).toMatch(/cor: rgb\(/);

      // protótipo foi junto na primeira mensagem e o design doc no system
      const primeiro = client.pedidos[0];
      expect(primeiro.messages[0].content.some((b) => b.type === 'image')).toBe(true);
      expect(primeiro.system[1].text).toContain('/api/avisos');
      expect(primeiro.fallbacks).toBe('default');
    },
  );
});

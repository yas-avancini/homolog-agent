import { describe, expect, it } from 'vitest';
import { avaliar, custoDaResposta, mensagemInicial, montarSistema } from '../src/agente.mjs';
import { validarConfig } from '../src/config.mjs';
import {
  exigirEnderecoPermitido,
  requisicaoPermitida,
  resolverCaminho,
} from '../src/navegador.mjs';
import { relatorioHtml } from '../src/relatorio.mjs';
import { carregarSegredos, ocultar, preencher } from '../src/segredos.mjs';

const configMinima = {
  url: 'http://localhost:3000',
  casos: [{ id: 'login', objetivo: 'Entrar', criterios: ['Mostra o painel'] }],
};

describe('config', () => {
  it('aplica os padrões', () => {
    const c = validarConfig(configMinima, '/tmp');
    expect(c.modelo).toBe('claude-opus-5-5');
    expect(c.maxCusto).toBe(2);
    expect(c.ambienteDeTeste).toBe(false);
    expect(c.designTecnico).toBeNull();
    expect(c.casos[0].prototipo).toEqual([]);
  });

  it('junta todos os erros numa mensagem só', () => {
    expect(() =>
      validarConfig(
        {
          url: 'ftp://x',
          modelo: 'gpt',
          marca: { cor: 'roxo' },
          casos: [{ id: 'A B', criterios: [] }],
        },
        '/tmp',
      ),
    ).toThrow(/url[\s\S]*modelo[\s\S]*marca\.cor[\s\S]*id[\s\S]*objetivo[\s\S]*criterios/);
  });

  it('resolve protótipo e design doc a partir da pasta da config', () => {
    const c = validarConfig(
      {
        ...configMinima,
        designTecnico: 'docs/design.md',
        casos: [
          { ...configMinima.casos[0], prototipo: [{ tela: 'Login', imagem: 'p/login.png' }] },
        ],
      },
      '/projeto',
    );
    expect(c.designTecnico).toBe('/projeto/docs/design.md');
    expect(c.casos[0].prototipo[0]).toMatchObject({
      imagem: '/projeto/p/login.png',
      formato: 'image/png',
    });
  });

  it('recusa id de caso repetido e protótipo que não é imagem', () => {
    const caso = { id: 'a', objetivo: 'x', criterios: ['y'] };
    expect(() => validarConfig({ ...configMinima, casos: [caso, caso] }, '/')).toThrow(/repetido/);
    expect(() =>
      validarConfig(
        { ...configMinima, casos: [{ ...caso, prototipo: [{ tela: 'T', imagem: 'a.pdf' }] }] },
        '/',
      ),
    ).toThrow(/prototipo/);
  });
});

describe('travas de segurança', () => {
  it('fora da máquina só roda com ambienteDeTeste declarado', () => {
    expect(() => exigirEnderecoPermitido('http://127.0.0.1:3000')).not.toThrow();
    expect(() => exigirEnderecoPermitido('https://app.cliente.com')).toThrow(/produção/);
    expect(() =>
      exigirEnderecoPermitido('https://staging.cliente.com', { ambienteDeTeste: true }),
    ).not.toThrow();
  });

  it('o agente não navega para fora do endereço testado', () => {
    const base = 'http://127.0.0.1:3000';
    expect(resolverCaminho(base, '/painel').href).toBe('http://127.0.0.1:3000/painel');
    expect(() => resolverCaminho(base, 'https://exemplo.com/roubar')).toThrow(/dentro/);
    expect(() => resolverCaminho(base, '//exemplo.com')).toThrow(/dentro/);
  });

  it('o navegador só fala com as origens liberadas', () => {
    const origens = new Set(['http://127.0.0.1:3000', 'https://cdn.cliente.com']);
    expect(requisicaoPermitida('http://127.0.0.1:3000/api/x', origens)).toBe(true);
    expect(requisicaoPermitida('https://cdn.cliente.com/a.js', origens)).toBe(true);
    expect(requisicaoPermitida('data:image/png;base64,AA', origens)).toBe(true);
    expect(requisicaoPermitida('https://atacante.com/coleta', origens)).toBe(false);
    expect(requisicaoPermitida('lixo', origens)).toBe(false);
  });
});

describe('segredos', () => {
  const segredos = carregarSegredos(['QA_SENHA', 'QA_TOKEN'], {
    QA_SENHA: 's3nh@',
    QA_TOKEN: 'tok',
  });

  it('exige a variável de ambiente de cada segredo', () => {
    expect(() => carregarSegredos(['QA_SENHA'], {})).toThrow(/QA_SENHA/);
  });

  it('preenche só na hora de digitar e recusa marcador não declarado', () => {
    expect(preencher('senha: {{QA_SENHA}}', segredos)).toBe('senha: s3nh@');
    expect(() => preencher('{{OUTRO}}', segredos)).toThrow(/não está em "segredos"/);
  });

  it('oculta o valor em qualquer texto que volta', () => {
    expect(ocultar('{"senha":"s3nh@","t":"tok"}', segredos)).toBe(
      '{"senha":"{{QA_SENHA}}","t":"{{QA_TOKEN}}"}',
    );
  });
});

describe('avaliação', () => {
  const caso = { id: 'x', criterios: ['a', 'b'], prototipo: [{ tela: 'Login' }] };
  const limpo = { erros: [], avisos: [], rede: [] };
  const veredito = (extra = {}) => ({
    funcional: { criterios: [{ atendido: true }, { atendido: true }] },
    ux: { telas_revisadas: ['Login'], divergencias: [] },
    tecnico: { observados: [], design: [] },
    resumo: 'ok',
    ...extra,
  });

  it('passa quando as três avaliações estão boas', () => {
    expect(avaliar(caso, veredito(), limpo).status).toBe('passou');
  });

  it('divergência só baixa vira ressalva e ainda passa; média reprova', () => {
    const baixa = veredito({
      ux: { telas_revisadas: ['Login'], divergencias: [{ severidade: 'baixa' }] },
    });
    const media = veredito({
      ux: { telas_revisadas: ['Login'], divergencias: [{ severidade: 'media' }] },
    });
    expect(avaliar(caso, baixa, limpo)).toMatchObject({
      status: 'passou',
      ux: { status: 'ressalvas' },
    });
    expect(avaliar(caso, media, limpo)).toMatchObject({
      status: 'falhou',
      ux: { status: 'divergente' },
    });
  });

  it('critério faltando, erro capturado ou requisito do design não atendido reprovam', () => {
    const faltando = veredito({ funcional: { criterios: [{ atendido: true }] } });
    expect(avaliar(caso, faltando, limpo).funcional.status).toBe('nao_atende');
    const com500 = { ...limpo, erros: [{ tipo: 'HTTP 500', detalhe: 'GET /api' }] };
    expect(avaliar(caso, veredito(), com500).tecnico.status).toBe('com_erros');
    const design = veredito({
      tecnico: {
        observados: [],
        design: [{ resultado: 'nao_atendido' }, { resultado: 'nao_verificavel' }],
      },
    });
    expect(avaliar(caso, design, limpo).tecnico.status).toBe('com_erros');
  });

  it('requisito não verificável e aviso 4xx não reprovam', () => {
    const v = veredito({ tecnico: { observados: [], design: [{ resultado: 'nao_verificavel' }] } });
    const com401 = { ...limpo, avisos: [{ tipo: 'HTTP 401', detalhe: 'POST /api/login' }] };
    expect(avaliar(caso, v, com401).status).toBe('passou');
  });

  it('interrupção reprova tudo, mesmo sem veredito', () => {
    const a = avaliar(caso, null, limpo, 'Teto de custo atingido');
    expect(a).toMatchObject({
      status: 'falhou',
      resumo: 'Teto de custo atingido',
      ux: { status: 'incompleta' },
    });
  });
});

describe('modelo', () => {
  it('custo usa o preço do modelo que respondeu, com cache', () => {
    const usage = {
      input_tokens: 1e6,
      output_tokens: 1e6,
      cache_read_input_tokens: 1e6,
      cache_creation_input_tokens: 0,
    };
    expect(custoDaResposta(usage, 'claude-opus-5-5')).toBeCloseTo(4 + 20 + 0.2);
    expect(custoDaResposta(usage, 'modelo-desconhecido')).toBeGreaterThanOrEqual(24.2);
  });

  it('design doc vai no system, em cache, marcado como documento', () => {
    expect(montarSistema(null)).toHaveLength(1);
    const [, doc] = montarSistema('POST /api/login responde 204');
    expect(doc.cache_control).toEqual({ type: 'ephemeral' });
    expect(doc.text).toMatch(/<design_doc>[\s\S]*204[\s\S]*<\/design_doc>/);
  });

  it('a primeira mensagem leva critérios numerados e as imagens do protótipo', () => {
    const config = validarConfig(configMinima, '/');
    const blocos = mensagemInicial(
      { objetivo: 'Entrar', criterios: ['A', 'B'] },
      config,
      [{ tela: 'Login', formato: 'image/png', base64: 'AA' }],
      true,
    );
    expect(blocos[0].text).toMatch(/1\. A\n2\. B/);
    expect(blocos[0].text).toMatch(/design doc técnico no contexto/);
    expect(blocos.at(-1)).toMatchObject({ type: 'image', source: { media_type: 'image/png' } });
  });
});

describe('relatório', () => {
  it('escapa o conteúdo da página e usa a marca', () => {
    const html = relatorioHtml(
      [{ caso: 'x', status: 'erro', motivo: '<script>alert(1)</script>' }],
      { nome: 'QA <Cliente>', cor: '#112233' },
    );
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('QA &lt;Cliente&gt;');
    expect(html).toContain('#112233');
  });
});

describe('resumo por cenário e critério', async () => {
  const { resumoDosCenarios } = await import('../src/resumo.mjs');
  it('marca cada critério e explica por que o cenário não foi aprovado', () => {
    const [login, pulado] = resumoDosCenarios([
      {
        caso: 'login',
        titulo: 'login com sucesso',
        criterios: ['Boas-vindas', 'Sair', 'Perfil'],
        status: 'falhou',
        video: 'video-login.webm',
        avaliacao: {
          funcional: {
            status: 'nao_atende',
            criterios: [
              { criterio: 'Boas-vindas', atendido: true, evidencia: 'Bem-vindo' },
              { criterio: 'Sair', atendido: false, evidencia: 'sem link' },
            ],
          },
          ux: { status: 'divergente' },
          tecnico: { status: 'sem_erros' },
        },
      },
      { caso: 'b', criterios: ['x'], status: 'nao_rodou', motivo: 'Teto de custo' },
    ]);
    expect(login).toMatchObject({
      titulo: 'login com sucesso',
      aprovado: false,
      situacao: 'Não aprovado',
      motivos: ['critério de aceite não atendido', 'UX diverge do protótipo'],
      video: 'video-login.webm',
    });
    expect(login.criterios.map((c) => c.situacao)).toEqual([
      'aprovado',
      'nao_aprovado',
      'nao_verificado',
    ]);
    expect(pulado).toMatchObject({ situacao: 'Não rodou', motivos: ['Teto de custo'] });
    expect(pulado.criterios[0].situacao).toBe('nao_verificado');
  });
});

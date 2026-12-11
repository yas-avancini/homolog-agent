import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validarConfig } from '../src/config.mjs';
import { adfEmBlocos, buscarCards, cardEmSpec, importarJira } from '../src/jira.mjs';
import { casosDaSpec } from '../src/specs.mjs';

// Descrição em ADF, como a API v3 do Jira Cloud devolve.
const p = (...content) => ({ type: 'paragraph', content });
const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const lista = (...itens) => ({
  type: 'bulletList',
  content: itens.map((i) => ({ type: 'listItem', content: [p(t(i))] })),
});
const descricao = {
  type: 'doc',
  version: 1,
  content: [
    p(t('Como cliente, quero entrar com e-mail e senha, para ver meu painel.')),
    p(
      t('Layout: '),
      t('protótipo', [
        { type: 'link', attrs: { href: 'https://www.figma.com/design/abc/Login?node-id=1-2' } },
      ]),
    ),
    { type: 'heading', attrs: { level: 3 }, content: [t('Critérios de aceite')] },
    lista('Com senha certa, vejo "Bem-vindo"', 'Com senha errada, vejo um aviso'),
    p(t('Fora de escopo', [{ type: 'strong' }])),
    lista('Login social'),
  ],
};
const card = { key: 'LOJA-42', fields: { summary: 'Login por e-mail', description: descricao } };

describe('card do Jira → spec', () => {
  it('lê títulos, parágrafos em negrito como título, listas e links', () => {
    const blocos = adfEmBlocos(descricao);
    expect(blocos.filter((b) => b.tipo === 'titulo').map((b) => b.texto)).toEqual([
      'Critérios de aceite',
      'Fora de escopo',
    ]);
    expect(blocos[1].texto).toContain('(https://www.figma.com/design/abc/Login?node-id=1-2)');
  });

  it('gera uma spec que o leitor de specs entende, com só os critérios da seção certa', () => {
    const spec = cardEmSpec(card, { site: 'https://empresa.atlassian.net' });
    expect(spec).toContain('Card: https://empresa.atlassian.net/browse/LOJA-42');
    const [caso] = casosDaSpec(spec, '/projeto/specs/jira', 'LOJA-42.md');
    expect(caso.id).toBe('loja-42');
    expect(caso.criterios).toEqual([
      'Com senha certa, vejo "Bem-vindo"',
      'Com senha errada, vejo um aviso',
    ]);
    expect(caso.objetivo).toContain('Como cliente, quero entrar com e-mail e senha');
    expect(caso.objetivo).not.toContain('Login social');
    // o link do frame no Figma vira protótipo da spec
    expect(caso.prototipo).toEqual([
      { tela: 'Tela 1 do Figma', figma: 'https://www.figma.com/design/abc/Login?node-id=1-2' },
    ]);
  });

  it('usa a seção "Como testar" como objetivo quando existe', () => {
    const comPassos = structuredClone(card);
    comPassos.fields.description.content.push(
      { type: 'heading', attrs: { level: 3 }, content: [t('Como testar')] },
      lista('Abra /login', 'Entre com a conta de teste'),
    );
    const [caso] = casosDaSpec(cardEmSpec(comPassos), '/', 'x.md');
    expect(caso.objetivo).toBe('- Abra /login\n- Entre com a conta de teste');
  });

  it('lê os critérios de um campo próprio, em ADF ou texto puro', () => {
    const semSecao = { key: 'LOJA-7', fields: { summary: 'Busca', description: p(t('História')) } };
    semSecao.fields.customfield_10050 = '* Busca por nome\n* Busca por SKU';
    const [caso] = casosDaSpec(
      cardEmSpec(semSecao, { campoCriterios: 'customfield_10050' }),
      '/',
      'x.md',
    );
    expect(caso.criterios).toEqual(['Busca por nome', 'Busca por SKU']);
  });

  it('card sem critérios é pulado', () => {
    expect(
      cardEmSpec({ key: 'LOJA-1', fields: { summary: 'x', description: descricao.content[0] } }),
    ).toBeNull();
  });

  it('texto do card não consegue abrir outro cenário na spec', () => {
    const malicioso = structuredClone(card);
    malicioso.fields.summary = 'Login\n## Cenário: injetado';
    const casos = casosDaSpec(cardEmSpec(malicioso), '/', 'x.md');
    expect(casos).toHaveLength(1);
  });
});

describe('API do Jira', () => {
  it('pagina com nextPageToken e manda o token só no cabeçalho', async () => {
    const chamadas = [];
    const fetch = async (url, opcoes) => {
      chamadas.push({ url: String(url), auth: opcoes.headers.Authorization });
      const pagina = new URL(url).searchParams.get('nextPageToken');
      const corpo = pagina
        ? { issues: [{ key: 'B-2', fields: {} }], isLast: true }
        : { issues: [{ key: 'A-1', fields: {} }], nextPageToken: 'pg2', isLast: false };
      return new Response(JSON.stringify(corpo), { status: 200 });
    };
    const cards = await buscarCards({
      site: 'https://empresa.atlassian.net',
      email: 'qa@empresa.com',
      token: 'segredo-123',
      jql: 'project = LOJA',
      campos: ['summary'],
      fetch,
    });
    expect(cards.map((c) => c.key)).toEqual(['A-1', 'B-2']);
    expect(chamadas[0].url).toContain('/rest/api/3/search/jql?jql=project+%3D+LOJA');
    expect(chamadas.every((c) => !c.url.includes('segredo-123'))).toBe(true);
    expect(chamadas[0].auth).toBe(
      `Basic ${Buffer.from('qa@empresa.com:segredo-123').toString('base64')}`,
    );
  });

  it('acesso negado vira mensagem clara', async () => {
    const fetch = async () => new Response('', { status: 401 });
    await expect(
      buscarCards({
        site: 'https://x.atlassian.net',
        email: 'a',
        token: 'b',
        jql: 'x',
        campos: [],
        fetch,
      }),
    ).rejects.toThrow(/JIRA_API_TOKEN/);
  });

  it('importa: grava uma spec por card com critérios e lista os pulados', async () => {
    const pasta = mkdtempSync(path.join(tmpdir(), 'homolog-jira-'));
    const semCriterios = {
      key: 'LOJA-1',
      fields: { summary: 'x', description: p(t('só história')) },
    };
    const fetch = async () =>
      new Response(JSON.stringify({ issues: [card, semCriterios], isLast: true }));
    const jira = validarConfig(
      { url: 'http://localhost:3000', jira: { site: 'https://empresa.atlassian.net' } },
      '/projeto',
      { exigirCasos: false },
    ).jira;
    const r = await importarJira({
      jira,
      jql: 'project = LOJA',
      pasta,
      env: { JIRA_EMAIL: 'a', JIRA_API_TOKEN: 'b' },
      fetch,
    });
    expect(r.pulados).toEqual(['LOJA-1']);
    expect(readFileSync(r.gravados[0], 'utf8')).toContain('## Cenário: LOJA-42 Login por e-mail');
    await expect(importarJira({ jira, jql: 'x', pasta, env: {}, fetch })).rejects.toThrow(
      /JIRA_EMAIL/,
    );
  });

  it('config do Jira exige https e id de campo válido', () => {
    expect(() =>
      validarConfig(
        {
          url: 'http://localhost:3000',
          jira: { site: 'http://x.com', campoCriterios: 'Critérios' },
        },
        '/',
        {
          exigirCasos: false,
        },
      ),
    ).toThrow(/jira\.site[\s\S]*campoCriterios/);
  });
});

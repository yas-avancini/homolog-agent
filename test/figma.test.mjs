import { describe, expect, it } from 'vitest';
import { validarConfig } from '../src/config.mjs';
import { baixarTelaDoFigma, especificacaoDoNo, lerLinkFigma } from '../src/figma.mjs';
import { casosDaSpec } from '../src/specs.mjs';

const LINK = 'https://www.figma.com/design/AbC123/Loja?node-id=12-34&t=x';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const frame = {
  id: '12:34',
  type: 'FRAME',
  name: 'Login',
  absoluteBoundingBox: { x: 100, y: 50, width: 1280, height: 860 },
  fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }],
  children: [
    {
      type: 'INSTANCE',
      name: 'Botão primário',
      absoluteBoundingBox: { x: 540, y: 450, width: 320, height: 44 },
      cornerRadius: 8,
      fills: [{ type: 'SOLID', color: { r: 91 / 255, g: 75 / 255, b: 214 / 255, a: 1 } }],
      layoutMode: 'HORIZONTAL',
      itemSpacing: 8,
      paddingTop: 12,
      paddingRight: 24,
      paddingBottom: 12,
      paddingLeft: 24,
      children: [
        {
          type: 'TEXT',
          name: 'label',
          characters: 'Acessar conta',
          style: {
            fontFamily: 'Inter',
            fontWeight: 600,
            fontSize: 16,
            textAlignHorizontal: 'CENTER',
          },
          fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }],
          absoluteBoundingBox: { x: 640, y: 462, width: 120, height: 20 },
        },
      ],
    },
    { type: 'TEXT', name: 'oculto', visible: false, characters: 'não aparece' },
  ],
};

describe('Figma', () => {
  it('lê chave e frame dos formatos de link', () => {
    expect(lerLinkFigma(LINK)).toEqual({ chave: 'AbC123', no: '12:34' });
    expect(lerLinkFigma('https://figma.com/file/K/x?node-id=1%3A2')).toEqual({
      chave: 'K',
      no: '1:2',
    });
    expect(lerLinkFigma('https://www.figma.com/design/K/branch/B9/x?node-id=1-2').chave).toBe('B9');
    expect(lerLinkFigma('https://www.figma.com/design/K/x').no).toBeNull();
    expect(lerLinkFigma('https://figma.com.evil.io/design/K/x?node-id=1-2')).toBeNull();
    expect(lerLinkFigma('http://www.figma.com/design/K/x?node-id=1-2')).toBeNull();
  });

  it('resume o frame com valores exatos e sem nós ocultos', () => {
    const spec = especificacaoDoNo(frame);
    expect(spec).toContain(
      'instance "Botão primário" · fundo #5B4BD6 · raio 8 · auto layout horizontal, espaço 8, padding 12/24/12/24 · 320×44 em (440, 400)',
    );
    expect(spec).toContain(
      'texto "Acessar conta" · Inter 600 16px · cor #FFFFFF · alinhado center',
    );
    expect(spec).not.toContain('não aparece');
  });

  it('baixa imagem e nós com o token só no cabeçalho', async () => {
    const chamadas = [];
    const fetch = async (url, opcoes = {}) => {
      chamadas.push({ url: String(url), token: opcoes.headers?.['X-Figma-Token'] });
      const u = String(url);
      if (u.includes('/v1/images/'))
        return Response.json({ err: null, images: { '12:34': 'https://s3.figma.test/r.png' } });
      if (u.includes('/nodes')) return Response.json({ nodes: { '12:34': { document: frame } } });
      return new Response(PNG);
    };
    const tela = await baixarTelaDoFigma(LINK, { token: 'figd_segredo', fetch });
    expect(tela.formato).toBe('image/png');
    expect(Buffer.from(tela.base64, 'base64')).toEqual(PNG);
    expect(tela.especificacao).toContain('Acessar conta');
    expect(chamadas[0].url).toBe(
      'https://api.figma.com/v1/images/AbC123?ids=12%3A34&format=png&scale=1',
    );
    expect(chamadas.every((c) => !c.url.includes('figd_segredo'))).toBe(true);
    // o token vai para a API do Figma, nunca para o endereço da imagem renderizada
    expect(chamadas.find((c) => c.url.includes('s3.figma.test')).token).toBeUndefined();
    expect(
      chamadas
        .filter((c) => c.url.startsWith('https://api.figma.com'))
        .every((c) => c.token === 'figd_segredo'),
    ).toBe(true);
  });

  it('erros claros: sem token, sem frame, acesso negado', async () => {
    await expect(baixarTelaDoFigma(LINK, {})).rejects.toThrow(/FIGMA_TOKEN/);
    await expect(
      baixarTelaDoFigma('https://www.figma.com/design/K/x', { token: 't' }),
    ).rejects.toThrow(/node-id/);
    const negado = async () => new Response('', { status: 403 });
    await expect(baixarTelaDoFigma(LINK, { token: 't', fetch: negado })).rejects.toThrow(/recusou/);
  });

  it('spec e config aceitam o link do Figma como protótipo', () => {
    const [caso] = casosDaSpec(
      `## Cenário: login\n### Objetivo\nEntrar\n### Critérios de aceite\n- entra\n### Protótipo\n- Tela de login: ${LINK}\n`,
      '/p/specs',
      'login.md',
    );
    expect(caso.prototipo).toEqual([{ tela: 'Tela de login', figma: LINK }]);
    const config = validarConfig({ url: 'http://localhost:3000', casos: [caso] }, '/p');
    expect(config.casos[0].prototipo[0]).toMatchObject({ figma: LINK, formato: 'image/png' });
    expect(() =>
      validarConfig(
        {
          url: 'http://localhost:3000',
          casos: [
            { ...caso, prototipo: [{ tela: 'x', figma: 'https://www.figma.com/design/K/x' }] },
          ],
        },
        '/p',
      ),
    ).toThrow(/Copy link to selection/);
  });
});

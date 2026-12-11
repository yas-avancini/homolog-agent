import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerConfig } from '../src/config.mjs';
import { casosDaSpec, idDoTitulo } from '../src/specs.mjs';

const SPEC = `# Checkout

Contexto da spec, ignorado.

## Cenário: Pagamento com cartão
id: cartao

### Objetivo
Adicione um produto ao carrinho
e pague com cartão.

### Critérios de aceite
- Mostra o pedido confirmado
* Dado um cartão recusado, quando pago, então vejo o motivo

### Protótipo
- Confirmação: telas/ok.png

## Cenário: Carrinho vazio
### Critérios de aceitação
- O botão Pagar fica desabilitado
`;

describe('specs em Markdown', () => {
  it('cada "## " vira um caso, com objetivo, critérios e protótipo', () => {
    const [cartao, vazio] = casosDaSpec(SPEC, '/projeto/specs', 'checkout.md');
    expect(cartao).toMatchObject({
      id: 'cartao',
      objetivo: 'Adicione um produto ao carrinho\ne pague com cartão.',
      criterios: [
        'Mostra o pedido confirmado',
        'Dado um cartão recusado, quando pago, então vejo o motivo',
      ],
      prototipo: [{ tela: 'Confirmação', imagem: '/projeto/specs/telas/ok.png' }],
      origem: 'checkout.md:5',
    });
    expect(vazio).toMatchObject({
      id: 'carrinho-vazio',
      objetivo: '',
      criterios: ['O botão Pagar fica desabilitado'],
    });
  });

  it('id sai do título sem acento nem "Cenário:"', () => {
    expect(idDoTitulo('Cenário: Login com Ação rápida!')).toBe('login-com-acao-rapida');
  });

  it('protótipo fora do formato aponta a linha', () => {
    expect(() => casosDaSpec('## A\n### Protótipo\n- sem dois pontos', '/', 'a.md')).toThrow(
      /a\.md:3/,
    );
  });

  it('a config junta casos do JSON e das specs, e o erro aponta o arquivo da spec', () => {
    const pasta = mkdtempSync(path.join(tmpdir(), 'homolog-specs-'));
    mkdirSync(path.join(pasta, 'specs'));
    writeFileSync(
      path.join(pasta, 'specs', 'b.md'),
      '## Sem objetivo\n### Critérios de aceite\n- algo\n',
    );
    writeFileSync(
      path.join(pasta, 'specs', 'a.md'),
      '## Home\n### Objetivo\nAbra a home\n### Critérios de aceite\n- carrega\n',
    );
    const base = { url: 'http://localhost:3000', specs: 'specs' };
    writeFileSync(path.join(pasta, 'qa.json'), JSON.stringify(base));
    expect(() => lerConfig(path.join(pasta, 'qa.json'))).toThrow(/b\.md:1\.objetivo/);

    writeFileSync(path.join(pasta, 'specs', 'b.md'), '');
    writeFileSync(
      path.join(pasta, 'qa.json'),
      JSON.stringify({ ...base, casos: [{ id: 'json', objetivo: 'x', criterios: ['y'] }] }),
    );
    expect(lerConfig(path.join(pasta, 'qa.json')).casos.map((c) => c.id)).toEqual(['json', 'home']);
  });
});

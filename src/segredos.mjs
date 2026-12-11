// Senhas e outros dados sensíveis dos testes.
//
// O caso escreve {{QA_SENHA}}; o valor real só entra no navegador, na hora de
// digitar. O modelo vê o marcador, nunca o valor, e todo texto que volta da
// página para o modelo ou para o relatório passa por `ocultar`.

const MARCADOR = /\{\{\s*([A-Z_][A-Z0-9_]*)\s*\}\}/g;

/** Lê da variável de ambiente cada segredo declarado na config. */
export function carregarSegredos(nomes, env = process.env) {
  const faltando = nomes.filter((n) => !env[n]);
  if (faltando.length)
    throw new Error(`Defina as variáveis de ambiente dos segredos: ${faltando.join(', ')}`);
  return new Map(nomes.map((n) => [n, env[n]]));
}

/** Troca os marcadores pelo valor real. Marcador não declarado é erro, para não digitar lixo. */
export function preencher(texto, segredos) {
  return String(texto).replace(MARCADOR, (_, nome) => {
    if (!segredos.has(nome))
      throw new Error(`Segredo {{${nome}}} não está em "segredos" na config`);
    return segredos.get(nome);
  });
}

/** Troca qualquer valor de segredo que apareça no texto pelo marcador dele. */
export function ocultar(texto, segredos) {
  let saida = String(texto ?? '');
  // Valores maiores primeiro: se um segredo contém outro, o maior some inteiro.
  const pares = [...segredos].sort((a, b) => b[1].length - a[1].length);
  for (const [nome, valor] of pares) saida = saida.split(valor).join(`{{${nome}}}`);
  return saida;
}

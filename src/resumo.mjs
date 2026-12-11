// Resumo da execução para o topo dos relatórios: cada cenário e cada critério
// de aceite como aprovado ou não aprovado, com o motivo e o vídeo do teste.

const MOTIVOS = {
  nao_atende: 'critério de aceite não atendido',
  divergente: 'UX diverge do protótipo',
  incompleta: 'revisão de UX incompleta',
  com_erros: 'erro técnico',
};

/**
 * Um item por cenário: { id, titulo, aprovado, situacao, motivos[], video,
 * criterios: [{ texto, situacao: 'aprovado' | 'nao_aprovado' | 'nao_verificado', evidencia }] }.
 * O critério vem do parecer do agente, na ordem dada; o cenário só é aprovado
 * quando funcional, UX e técnico passam.
 */
export function resumoDosCenarios(resultados) {
  return resultados.map((r) => {
    const a = r.avaliacao;
    const verificados = a?.funcional.criterios ?? [];
    const textos = r.criterios?.length ? r.criterios : verificados.map((c) => c.criterio);
    const criterios = textos.map((texto, i) => {
      const c = verificados[i];
      if (!c) return { texto, situacao: 'nao_verificado', evidencia: '' };
      return { texto, situacao: c.atendido ? 'aprovado' : 'nao_aprovado', evidencia: c.evidencia };
    });
    let motivos;
    if (!a) motivos = [r.motivo ?? 'não rodou'];
    else
      motivos = [a.funcional.status, a.ux.status, a.tecnico.status]
        .map((s) => MOTIVOS[s])
        .filter(Boolean);
    return {
      id: r.caso,
      titulo: r.titulo ?? r.caso,
      aprovado: r.status === 'passou',
      situacao: {
        passou: 'Aprovado',
        falhou: 'Não aprovado',
        erro: 'Erro',
        nao_rodou: 'Não rodou',
      }[r.status],
      motivos: r.status === 'passou' ? [] : motivos,
      video: r.video,
      criterios,
    };
  });
}

export const ROTULO_CRITERIO = {
  aprovado: '✅ Aprovado',
  nao_aprovado: '❌ Não aprovado',
  nao_verificado: '➖ Não verificado',
};

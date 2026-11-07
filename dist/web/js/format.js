/**
 * Formatação dos campos para exibição. Um único código usado pelo navegador (<script>) e pelo Node (require),
 * assim a tela e o CSV mostram exatamente o mesmo texto.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BGFormat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
  const fmtNum = (n, d = 2) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d });

  /** Texto legível de um campo. Aceita o valor coletado (objeto) ou uma edição manual (texto/número). */
  function formatField(key, v) {
    if (isEmpty(v)) return '';
    if (Array.isArray(v)) return v.join('; ');
    const isObj = typeof v === 'object';
    switch (key) {
      case 'jogadores':
      case 'duracao':
        return isObj ? v.texto || (v.min === v.max ? String(v.min) : v.min + '-' + v.max) : String(v);
      case 'joguei':
        return v ? 'Sim' : 'Não';
      case 'idade':
        return v + '+';
      case 'ano':
        return String(v); // sem separador de milhar
      case 'complexidade':
        return isObj ? v.texto || fmtNum(v.valor) : typeof v === 'number' ? fmtNum(v) : String(v);
      case 'notaRank':
        return isObj ? fmtNum(v.valor, 1) + (v.posicao ? ' (#' + v.posicao + ')' : '') : fmtNum(v, 1);
      case 'interacao':
      case 'sorte':
      case 'downtime':
      case 'rejogabilidade':
        return isObj ? ((v.texto || '') + (v.valor != null ? ' (' + fmtNum(v.valor, 1) + ')' : '')).trim() : String(v);
      default:
        return typeof v === 'number' ? fmtNum(v) : String(v);
    }
  }

  /**
   * Nível de complexidade de 1 (Leve) a 5 (Pesado), ou null sem dados.
   * Usa o rótulo ("2,2 · Leve-médio") e, se não houver, a média numérica arredondada (mesma regra do mapeamento).
   */
  function complexityLevel(v) {
    if (isEmpty(v)) return null;
    const plain = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const faixas = ['leve', 'leve-medio', 'medio', 'medio-pesado', 'pesado'];
    const texto = typeof v === 'object' ? v.texto : typeof v === 'string' ? v : null;
    if (texto) {
      const m = plain(texto).match(/leve-medio|medio-pesado|leve|medio|pesado/); // compostos primeiro
      if (m) return faixas.indexOf(m[0]) + 1;
    }
    const n = typeof v === 'object' ? Number(v.valor) : Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : null;
  }

  return { isEmpty, fmtNum, formatField, complexityLevel };
});

/**
 * Lógica pura dos filtros da galeria (sem DOM): critérios disponíveis, como ler o valor de cada jogo,
 * como testar um filtro e como resumi-lo. Usado pela interface (app.js) e testado no Node.
 *
 * Tipos de critério:
 *   range  intervalo numérico (mín/máx). Jogo com faixa (ex.: 2-4 jogadores) casa se a faixa se sobrepõe ao intervalo.
 *   multi  escolha de valores; "qualquer" (OR) ou "todos" (AND, só para listas)
 *   bool   Sim / Não
 * Jogo sem valor para um critério ativo não aparece (não dá para saber se casa).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./format'));
  else root.BGFilters = factory(root.BGFormat);
})(typeof self !== 'undefined' ? self : this, function (F) {
  const { isEmpty, complexityLevel } = F;

  const plain = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const fmt = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2, useGrouping: false }); // sem milhar: "2015", não "2.015"

  const LEVELS = {
    complexidade: ['Leve', 'Leve-médio', 'Médio', 'Médio-pesado', 'Pesado'],
    alta: ['Muito baixa', 'Baixa', 'Média', 'Alta', 'Muito alta'], // interação, sorte, rejogabilidade
    alto: ['Muito baixo', 'Baixo', 'Médio', 'Alto', 'Muito alto'], // downtime
  };

  // ------------------------------------------------------------ leitura de valores
  const toNum = (v) => {
    if (v && typeof v === 'object') v = v.valor;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') {
      const n = parseFloat(v.replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  /** Valor numérico ou faixa -> [mín, máx]; null se não houver número. */
  function interval(v) {
    if (isEmpty(v)) return null;
    if (typeof v === 'object' && (v.min != null || v.max != null)) {
      const lo = toNum(v.min);
      const hi = toNum(v.max);
      if (lo == null && hi == null) return null;
      return [lo == null ? hi : lo, hi == null ? lo : hi];
    }
    if (typeof v === 'string' && /\d\D+\d/.test(v)) {
      const nums = (v.match(/\d+(?:[.,]\d+)?/g) || []).map((s) => parseFloat(s.replace(',', '.')));
      return nums.length ? [Math.min(...nums), Math.max(...nums)] : null;
    }
    const n = toNum(v);
    return n == null ? null : [n, n];
  }

  const list = (v) => (Array.isArray(v) ? v.filter((x) => !isEmpty(x)).map(String) : isEmpty(v) ? [] : [String(v)]);
  const text = (v) => (isEmpty(v) ? [] : [typeof v === 'object' ? String(v.texto || '') : String(v)].filter(Boolean));

  /** Rótulo de nível (Baixa…Muito alta) a partir do objeto coletado, de um texto digitado ou de um número. */
  function levelOf(labels) {
    return (v) => {
      if (isEmpty(v)) return [];
      const t = typeof v === 'object' ? v.texto : typeof v === 'string' ? v : null;
      if (t) {
        const hit = labels.find((l) => plain(l) === plain(t));
        return [hit || String(t)];
      }
      const n = toNum(v);
      return n == null ? [] : [labels[Math.min(5, Math.max(1, Math.round(n))) - 1]];
    };
  }

  // `get(key)` devolve o valor atual do jogo (já com edições manuais); `preco` vem do arquivo de valores pagos.
  const CRITERIA = [
    { key: 'ano', label: 'Ano', type: 'range', read: (g) => interval(g('ano')) },
    { key: 'jogadores', label: 'Nº de jogadores', type: 'range', read: (g) => interval(g('jogadores')), hint: 'Jogos que aceitam essa quantidade de jogadores' },
    { key: 'duracao', label: 'Duração (min)', type: 'range', read: (g) => interval(g('duracao')) },
    { key: 'idade', label: 'Idade mínima (anos)', type: 'range', read: (g) => interval(g('idade')) },
    { key: 'complexidade', label: 'Complexidade', type: 'multi', options: LEVELS.complexidade, read: (g) => { const l = complexityLevel(g('complexidade')); return l ? [LEVELS.complexidade[l - 1]] : []; } },
    { key: 'notaMedia', label: 'Nota média', type: 'range', read: (g) => interval(toNum(g('notaMedia'))) },
    { key: 'notaRank', label: 'Nota rank', type: 'range', read: (g) => interval(toNum(g('notaRank'))) },
    { key: 'minhaAvaliacao', label: 'Minha avaliação', type: 'range', read: (g) => interval(toNum(g('minhaAvaliacao'))) },
    { key: 'joguei', label: 'Joguei', type: 'bool', read: (g) => { const v = g('joguei'); return v === true || v === false ? v : null; } },
    { key: 'ehExpansao', label: 'É expansão', type: 'bool', read: (g) => g('ehExpansao') === true }, // sem informação = jogo base
    { key: 'jogoBase', label: 'Expansão de (jogo base)', type: 'multi', read: (g) => (g('ehExpansao') === true && !isEmpty(g('jogoBase')) ? [String(g('jogoBase'))] : []) },
    { key: 'designers', label: 'Designer(s)', type: 'multi', lista: true, read: (g) => list(g('designers')) },
    { key: 'dominios', label: 'Domínio(s)', type: 'multi', lista: true, read: (g) => list(g('dominios')) },
    { key: 'mecanicas', label: 'Mecânica(s)', type: 'multi', lista: true, read: (g) => list(g('mecanicas')) },
    { key: 'temas', label: 'Tema(s)', type: 'multi', lista: true, read: (g) => list(g('temas')) },
    { key: 'interacao', label: 'Interação', type: 'multi', options: LEVELS.alta, read: (g) => levelOf(LEVELS.alta)(g('interacao')) },
    { key: 'sorte', label: 'Sorte', type: 'multi', options: LEVELS.alta, read: (g) => levelOf(LEVELS.alta)(g('sorte')) },
    { key: 'downtime', label: 'Downtime', type: 'multi', options: LEVELS.alto, read: (g) => levelOf(LEVELS.alto)(g('downtime')) },
    { key: 'rejogabilidade', label: 'Rejogabilidade', type: 'multi', options: LEVELS.alta, read: (g) => levelOf(LEVELS.alta)(g('rejogabilidade')) },
    { key: 'idioma', label: 'Idioma', type: 'multi', read: (g) => text(g('idioma')) },
    { key: 'dependenciaIdioma', label: 'Dependência de idioma', type: 'multi', read: (g) => text(g('dependenciaIdioma')) },
    { key: 'preco', label: 'Preço pago (R$)', type: 'range', read: (g) => interval(toNum(g('preco'))) },
  ];
  const byKey = Object.fromEntries(CRITERIA.map((c) => [c.key, c]));

  // ------------------------------------------------------------------ estado
  function emptyState(c) {
    if (c.type === 'range') return { min: null, max: null };
    if (c.type === 'bool') return { value: null };
    return { values: [], mode: 'any' };
  }

  function isActive(c, st) {
    if (!st) return false;
    if (c.type === 'range') return st.min != null || st.max != null;
    if (c.type === 'bool') return st.value === true || st.value === false;
    return Array.isArray(st.values) && st.values.length > 0;
  }

  function matches(c, st, get) {
    if (c.type === 'range') {
      const iv = c.read(get);
      if (!iv) return false;
      const lo = st.min == null ? -Infinity : st.min;
      const hi = st.max == null ? Infinity : st.max;
      return iv[0] <= hi && iv[1] >= lo;
    }
    if (c.type === 'bool') return c.read(get) === st.value;
    const vals = c.read(get);
    if (!vals.length) return false;
    return st.mode === 'all' ? st.values.every((v) => vals.includes(v)) : st.values.some((v) => vals.includes(v));
  }

  /** Busca por nome ignorando acentos e maiúsculas; todas as palavras digitadas precisam aparecer. */
  function matchesQuery(name, query) {
    const words = plain(query).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const n = plain(name);
    return words.every((w) => n.includes(w));
  }

  /**
   * @param {string[]} names       nomes de todos os jogos
   * @param {(name:string)=>(key:string)=>any} getFor  leitor de valores por jogo
   * @param {{key:string,state:object}[]} filters
   * @returns {Set<string>} nomes que passam na busca e em todos os filtros ativos
   */
  function filterNames(names, getFor, filters = [], query = '') {
    const ativos = filters.filter((f) => byKey[f.key] && isActive(byKey[f.key], f.state));
    const out = new Set();
    for (const name of names) {
      if (!matchesQuery(name, query)) continue;
      const get = getFor(name);
      if (ativos.every((f) => matches(byKey[f.key], f.state, get))) out.add(name);
    }
    return out;
  }

  // ---------------------------------------------------- opções, limites, resumo
  /** Valores possíveis de um critério `multi` com a contagem de jogos. Níveis fixos mantêm a ordem; listas, por contagem. */
  function optionsFor(c, names, getFor) {
    const counts = new Map();
    for (const name of names) for (const v of new Set(c.read(getFor(name)))) counts.set(v, (counts.get(v) || 0) + 1);
    if (c.options) {
      const extra = [...counts.keys()].filter((v) => !c.options.includes(v)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return [...c.options, ...extra].map((value) => ({ value, count: counts.get(value) || 0 }));
    }
    return [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pt-BR'));
  }

  /** Menor e maior valor existente de um critério `range` (para dar dica nos campos). */
  function boundsFor(c, names, getFor) {
    let min = null;
    let max = null;
    for (const name of names) {
      const iv = c.read(getFor(name));
      if (!iv) continue;
      if (min === null || iv[0] < min) min = iv[0];
      if (max === null || iv[1] > max) max = iv[1];
    }
    return { min, max };
  }

  function summary(c, st) {
    if (!isActive(c, st)) return 'escolher…';
    if (c.type === 'bool') return st.value ? 'Sim' : 'Não';
    if (c.type === 'range') {
      if (st.min != null && st.max != null) return st.min === st.max ? fmt(st.min) : `${fmt(st.min)} – ${fmt(st.max)}`;
      return st.min != null ? `≥ ${fmt(st.min)}` : `≤ ${fmt(st.max)}`;
    }
    const v = st.values;
    const txt = v.length <= 2 ? v.join(st.mode === 'all' ? ' + ' : ', ') : `${v[0]}, ${v[1]} +${v.length - 2}`;
    return st.mode === 'all' && v.length > 1 ? `todos: ${txt}` : txt;
  }

  return { CRITERIA, byKey, LEVELS, plain, emptyState, isActive, matches, matchesQuery, filterNames, optionsFor, boundsFor, summary, interval };
});

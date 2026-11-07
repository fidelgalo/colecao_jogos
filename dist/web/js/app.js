/**
 * Galeria da coleção. Dados (todos gerados/mantidos fora deste arquivo):
 * Os dados vêm de web/js/data.js: do Supabase (nuvem, com login) quando web/config.js está preenchido; senão dos
 * arquivos data/*.js (modo local, edições no navegador). Aqui só há interface.
 * Formatação: web/js/format.js (a mesma do CSV).
 */
(function () {
  'use strict';

  const { formatField, fmtNum, isEmpty, complexityLevel } = window.BGFormat;
  const Fl = window.BGFilters;
  let CATALOG = [];
  let DETAILS = null;
  let PAID = { jogos: {} };
  let edits = {}; // { nome: { campo: valor } } — o que você editou (sincronizado na nuvem)
  let data = null; // fonte de dados (web/js/data.js)

  // Campos pessoais que podem ser preenchidos/corrigidos aqui (ficam salvos neste navegador).
  const EDITABLE = {
    minhaAvaliacao: { type: 'number', min: 0, max: 10 },
    joguei: { type: 'bool' },
    precoPago: { type: 'number', min: 0, max: 1000000 },
    interacao: { type: 'text' },
    sorte: { type: 'text' },
    downtime: { type: 'text' },
    rejogabilidade: { type: 'text' },
  };

  // Barras de complexidade: 1ª verde → 5ª vermelha; as acesas são as até o nível do jogo
  const BAR_COLORS = ['#22c55e', '#a3e635', '#facc15', '#fb923c', '#ef4444'];

  // Faixa de resumo no cabeçalho do painel (mesma linha horizontal)
  const HEADER_STATS = [['ano', 'Ano'], ['complexidade', 'Complexidade'], ['notaMedia', 'Nota média'], ['notaRank', 'Nota rank']];

  // Corpo do painel: cada bloco é uma grade com `cols` colunas; sem títulos de seção.
  const BLOCKS = [
    { cols: 3, fields: [['jogadores', 'Nº de jogadores'], ['complexidade', 'Complexidade'], ['duracao', 'Duração']] },
    { cols: 3, fields: [['idade', 'Idade'], ['idioma', 'Idioma'], ['dependenciaIdioma', 'Dependência de idioma']] },
    { cols: 2, fields: [['dominios', 'Domínio(s)', 'wide'], ['mecanicas', 'Mecânica(s)', 'wide'], ['temas', 'Tema(s)', 'wide']] },
    { cols: 2, fields: [['minhaAvaliacao', 'Minha avaliação'], ['joguei', 'Joguei'], ['precoPago', 'Preço pago (R$)'], ['interacao', 'Interação'], ['sorte', 'Sorte'], ['downtime', 'Downtime'], ['rejogabilidade', 'Rejogabilidade']] },
    { expansion: true }, // É expansão / Expansão de
    { cols: 2, fields: [['descricao', 'Descrição', 'wide']] },
  ];

  // ------------------------------------------------------------ edições locais
  const collected = (name, key) => (DETAILS && DETAILS[name] ? DETAILS[name][key] : null);
  function getValue(name, key) {
    if (edits[name] && edits[name][key] !== undefined) return edits[name][key];
    return collected(name, key);
  }

  /** Preço pago: sua edição (nuvem/navegador) ou, no modo local, o valor do arquivo data/paid.js. */
  function paidOf(name) {
    const v = getValue(name, 'precoPago');
    if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) return Number(v);
    const p = PAID.jogos && PAID.jogos[name];
    return p === null || p === undefined || !Number.isFinite(Number(p)) ? null : Number(p);
  }

  /** Grava (ou desfaz, com undefined) uma edição manual e persiste. */
  function setEdit(name, key, val) {
    edits[name] = edits[name] || {};
    if (val === undefined) delete edits[name][key]; else edits[name][key] = val;
    if (!Object.keys(edits[name]).length) delete edits[name];
    data.saveEdit(name, edits[name] || null);
  }

  // ---------------------------------------------------------------- expansões
  // ehExpansao (Sim/Não; a API já informa o tipo) e jogoBase (um jogo da sua coleção, escolhido por você).
  const isExpansion = (name) => getValue(name, 'ehExpansao') === true;
  const baseOf = (name) => { const b = isExpansion(name) ? getValue(name, 'jogoBase') : null; return b && b !== name ? String(b) : null; };
  const expansionsOf = (base) => CATALOG.map((e) => e.nome).filter((n) => baseOf(n) === base);
  const gameByName = (name) => { const e = CATALOG.find((c) => c.nome === name); return e ? { name: e.nome, image: e.imagem } : null; };
  /** Volta ao valor coletado: sem valor coletado apaga a edição; com valor coletado grava vazio para anulá-lo. */
  const clearEdit = (name, key) => setEdit(name, key, collected(name, key) ? '' : undefined);

  // ------------------------------------------------------------------ helpers
  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text; // textContent: os textos vêm da web, nunca como HTML
    return e;
  }

  // -------------------------------------------------------------- resumo do card
  function cardMeta(name) {
    const parts = [];
    const ano = getValue(name, 'ano');
    const jog = formatField('jogadores', getValue(name, 'jogadores'));
    const dur = formatField('duracao', getValue(name, 'duracao'));
    if (ano) parts.push(String(ano));
    if (jog) parts.push(jog + ' jog.');
    if (dur) parts.push(dur);
    const nota = getValue(name, 'notaMedia');
    if (!parts.length && isEmpty(nota)) return null;
    const box = el('div', 'game-meta');
    box.appendChild(document.createTextNode(parts.join(' · ')));
    if (!isEmpty(nota)) {
      if (parts.length) box.appendChild(document.createTextNode(' · '));
      box.appendChild(el('span', 'nota', '★ ' + fmtNum(nota)));
    }
    return box;
  }

  const metaSlots = new Map();
  const relSlots = new Map(); // nome -> { badge, rel }
  const priceSlots = new Map(); // nome -> elemento da linha de preço
  function refreshCard(name) {
    const slot = metaSlots.get(name);
    if (!slot) return;
    slot.replaceChildren();
    const meta = cardMeta(name);
    if (meta) slot.appendChild(meta);

    const ps = priceSlots.get(name);
    if (ps) {
      ps.replaceChildren();
      const paid = paidOf(name);
      if (paid !== null) {
        const row = el('div', 'price-row');
        row.appendChild(el('span', '', '💰 Pago:'));
        row.appendChild(el('span', 'price-pago', 'R$ ' + paid.toFixed(2)));
        ps.appendChild(row);
      }
    }

    const r = relSlots.get(name);
    if (!r) return;
    const exp = isExpansion(name);
    const base = baseOf(name);
    r.badge.hidden = !exp;
    r.rel.hidden = !base;
    r.rel.textContent = base ? '↳ ' + base : '';
    const card = cards.get(name);
    if (card) card.title = name + (exp ? ' — expansão' + (base ? ' de ' + base : '') : '');
  }

  // ------------------------------------------------------------------- painel
  function valueNode(key, v) {
    const box = el('div', 'detail-value');
    if (isEmpty(v)) { box.classList.add('vazio'); box.textContent = '—'; return box; }
    if (Array.isArray(v)) { v.forEach((t) => box.appendChild(el('span', 'tag', t))); return box; }
    if (key === 'descricao') box.classList.add('descricao');
    box.textContent = formatField(key, v);
    return box;
  }

  function editorNode(name, key) {
    const spec = EDITABLE[key];
    const edited = edits[name] ? edits[name][key] : undefined;
    const hint = key === 'precoPago' ? (PAID.jogos && PAID.jogos[name] != null ? fmtNum(PAID.jogos[name]) : '') : formatField(key, collected(name, key));
    let input;
    if (spec.type === 'bool') {
      input = el('select');
      [['', hint ? 'Coletado: ' + hint : '—'], ['true', 'Sim'], ['false', 'Não']].forEach(([val, label]) => {
        const o = el('option', '', label); o.value = val; input.appendChild(o);
      });
      input.value = edited === true ? 'true' : edited === false ? 'false' : '';
    } else {
      input = el('input');
      input.type = 'text';
      if (spec.type === 'number') input.inputMode = 'decimal'; // aceita "9,5" e "9.5"
      input.value = isEmpty(edited) ? '' : String(edited).replace('.', spec.type === 'number' ? ',' : '.');
      input.placeholder = hint ? hint + ' (coletado)' : '—';
    }
    input.addEventListener('change', () => {
      const raw = input.value.trim();
      let val;
      if (raw === '') val = undefined; // volta ao valor coletado
      else if (spec.type === 'bool') val = raw === 'true';
      else if (spec.type === 'number') val = Math.min(spec.max, Math.max(spec.min, parseFloat(raw.replace(',', '.'))));
      else val = /^-?\d+([.,]\d+)?$/.test(raw) ? parseFloat(raw.replace(',', '.')) : raw;
      if (typeof val === 'number' && isNaN(val)) val = undefined;
      setEdit(name, key, val);
      refreshCard(name);
      if (key === 'precoPago') renderStats();
      if (toolbarReady) applyFilters(); // a edição pode mudar quem aparece nos filtros
    });
    const wrap = el('div', 'detail-edit');
    wrap.appendChild(input);
    return wrap;
  }

  function exportEdits() {
    const blob = new Blob([JSON.stringify(edits, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'manual.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** Linha do cabeçalho: "Expansão de X" (nas expansões) ou "Expansões na coleção: A, B" (no jogo base). */
  function relationLine(name) {
    const box = el('div', 'modal-relation');
    const link = (n) => {
      const g = gameByName(n);
      if (!g) return document.createTextNode(n);
      const b = el('button', 'rel-link', n);
      b.type = 'button';
      b.addEventListener('click', () => openModal(g));
      return b;
    };
    const base = baseOf(name);
    if (base) {
      box.append(el('span', 'rel-tag', 'Expansão de'), link(base));
      return box;
    }
    const filhas = expansionsOf(name);
    if (!filhas.length) { box.hidden = true; return box; }
    box.appendChild(el('span', 'rel-tag', filhas.length === 1 ? 'Expansão na coleção:' : 'Expansões na coleção:'));
    filhas.forEach((n, i) => { if (i) box.appendChild(document.createTextNode(', ')); box.appendChild(link(n)); });
    return box;
  }

  /** "É expansão" (Sim/Não) e, quando Sim, "Expansão de" (busca entre os jogos da coleção). */
  function expansionBlock(game, relSlot) {
    const name = game.name;
    const grid = el('div', 'detail-grid cols-2');
    const afterChange = () => {
      relSlot.replaceWith((relSlot = relationLine(name)));
      refreshCard(name);
      const b = baseOf(name);
      if (b) refreshCard(b);
      if (toolbarReady) applyFilters();
    };
    const render = () => {
      grid.replaceChildren();

      // --- É expansão
      const rowA = el('div', 'detail-row');
      rowA.appendChild(el('div', 'detail-label', 'É expansão'));
      const sel = el('select');
      const hint = collected(name, 'ehExpansao');
      [['', hint === true ? 'Coletado: Sim' : hint === false ? 'Coletado: Não' : '—'], ['true', 'Sim'], ['false', 'Não']].forEach(([v, l]) => {
        const o = el('option', '', l); o.value = v; sel.appendChild(o);
      });
      const cur = edits[name] ? edits[name].ehExpansao : undefined;
      sel.value = cur === true ? 'true' : cur === false ? 'false' : '';
      sel.setAttribute('aria-label', 'É expansão');
      sel.addEventListener('change', () => {
        const raw = sel.value;
        const antesBase = baseOf(name);
        setEdit(name, 'ehExpansao', raw === '' ? undefined : raw === 'true');
        if (raw === '' && edits[name] && edits[name].jogoBase === '') setEdit(name, 'jogoBase', undefined); // volta ao coletado: recupera o jogo base coletado
        if (!isExpansion(name) && getValue(name, 'jogoBase')) clearEdit(name, 'jogoBase'); // deixou de ser expansão: solta o jogo base
        render();
        afterChange();
        if (antesBase) refreshCard(antesBase);
      });
      const wrapA = el('div', 'detail-edit'); wrapA.appendChild(sel);
      rowA.appendChild(wrapA);
      grid.appendChild(rowA);

      // --- Expansão de
      if (!isExpansion(name)) return;
      const rowB = el('div', 'detail-row');
      rowB.appendChild(el('div', 'detail-label', 'Expansão de'));
      const input = el('input');
      input.type = 'text';
      input.setAttribute('list', 'lista-jogos-base');
      input.placeholder = 'Digite para buscar um jogo da coleção…';
      input.setAttribute('aria-label', 'Jogo que esta expansão expande');
      input.autocomplete = 'off';
      input.value = baseOf(name) || '';
      const msg = el('div', 'detail-hint');
      msg.setAttribute('role', 'status');
      const dl = el('datalist');
      dl.id = 'lista-jogos-base';
      CATALOG.map((e) => e.nome).filter((n) => n !== name).sort((a, b) => a.localeCompare(b, 'pt-BR')).forEach((n) => dl.appendChild(el('option')).value = n);
      input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); msg.textContent = ''; });
      input.addEventListener('change', () => {
        const raw = input.value.trim();
        const antes = baseOf(name);
        if (raw === '') {
          clearEdit(name, 'jogoBase');
        } else {
          const alvo = CATALOG.map((e) => e.nome).find((n) => Fl.plain(n) === Fl.plain(raw));
          let erro = '';
          if (!alvo) erro = 'Não encontrei esse jogo na sua coleção. Escolha um da lista.';
          else if (alvo === name) erro = 'Um jogo não pode ser expansão de si mesmo.';
          else if (baseOf(alvo) === name) erro = alvo + ' já está marcado como expansão deste jogo.';
          if (erro) { input.setAttribute('aria-invalid', 'true'); msg.textContent = erro; return; }
          setEdit(name, 'jogoBase', alvo);
          input.value = alvo;
        }
        msg.textContent = '';
        afterChange();
        if (antes) refreshCard(antes);
      });
      const wrapB = el('div', 'detail-edit');
      wrapB.append(input, dl, msg);
      rowB.appendChild(wrapB);
      grid.appendChild(rowB);
    };
    render();
    return grid;
  }

  function complexityBars(v) {
    const level = complexityLevel(v);
    const texto = formatField('complexidade', v);
    const box = el('div', 'complexity-bars');
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', 'Complexidade: ' + (texto || 'sem dados'));
    box.title = texto || 'Sem dados';
    for (let i = 0; i < 5; i++) {
      const bar = el('span', 'bar');
      if (level && i < level) { bar.classList.add('on'); bar.style.background = BAR_COLORS[i]; }
      box.appendChild(bar);
    }
    return box;
  }

  function openModal(game) {
    const modal = document.getElementById('modal');
    modal.replaceChildren();

    const head = el('div', 'modal-head');
    const img = el('img');
    img.src = game.image; img.alt = game.name;
    img.onerror = () => img.remove();
    head.appendChild(img);
    const titleBox = el('div');
    const title = el('div', 'modal-title', game.name);
    title.id = 'modal-title';
    titleBox.appendChild(title);
    const d = DETAILS && DETAILS[game.name];
    if (d && d.url) {
      const sub = el('div', 'modal-sub');
      const a = el('a', '', 'Ver na Ludopédia');
      a.href = d.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      sub.appendChild(a);
      titleBox.appendChild(sub);
    }
    const designers = getValue(game.name, 'designers');
    if (!isEmpty(designers)) titleBox.appendChild(el('div', 'modal-designers', Array.isArray(designers) ? designers.join(', ') : String(designers)));
    let relSlot = relationLine(game.name);
    titleBox.appendChild(relSlot);
    head.appendChild(titleBox);
    const close = el('button', 'modal-close', '✕');
    close.setAttribute('aria-label', 'Fechar');
    close.addEventListener('click', closeModal);
    head.appendChild(close);

    const stats = el('div', 'modal-stats');
    HEADER_STATS.forEach(([key, label]) => {
      const v = getValue(game.name, key);
      const item = el('div', 'modal-stat');
      item.appendChild(el('div', 'modal-stat-label', label));
      if (key === 'complexidade') item.appendChild(complexityBars(v));
      else item.appendChild(el('div', 'modal-stat-value' + (isEmpty(v) ? ' vazio' : ''), isEmpty(v) ? '—' : formatField(key, v)));
      stats.appendChild(item);
    });
    head.appendChild(stats);
    modal.appendChild(head);

    const body = el('div', 'modal-body');
    BLOCKS.forEach((block) => {
      if (block.expansion) { body.appendChild(expansionBlock(game, relSlot)); return; }
      const grid = el('div', 'detail-grid cols-' + block.cols);
      block.fields.forEach(([key, label, wide]) => {
        const row = el('div', 'detail-row' + (wide ? ' wide' : ''));
        row.appendChild(el('div', 'detail-label', label));
        row.appendChild(EDITABLE[key] ? editorNode(game.name, key) : valueNode(key, getValue(game.name, key)));
        grid.appendChild(row);
      });
      body.appendChild(grid);
    });

    const actions = el('div', 'modal-actions');
    const btn = el('button', 'btn', data.mode === 'cloud' ? '⬇ Baixar cópia das minhas edições' : '⬇ Exportar minhas edições');
    btn.addEventListener('click', exportEdits);
    actions.appendChild(btn);
    actions.appendChild(el('span', '', data.mode === 'cloud'
      ? 'Suas edições são salvas na nuvem e aparecem em todos os seus aparelhos. Elas entram no CSV quando você roda npm run merge ou npm run sync no computador.'
      : 'Edições deste painel ficam salvas neste navegador. Para levá-las ao CSV: salve o arquivo baixado como data/manual.json e rode npm run merge.'));
    body.appendChild(actions);
    modal.appendChild(body);

    document.getElementById('modal-backdrop').classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.remove('open');
    document.body.style.overflow = '';
  }


  // ================================================ barra: busca, filtros e tamanho das capas
  const UI_KEY = 'bg_ui_v1';
  const SIZE = { min: 80, max: 400, step: 10 };
  const cards = new Map(); // nome -> elemento do card
  let toolbarReady = false;
  let filters = []; // [{ key, state }] — vários critérios ao mesmo tempo (E)
  let query = '';
  let pop = null; // popover aberto: { id, node, anchorKey?, anchorEl? }
  let ui = {}; // elementos da barra

  function loadUi() {
    try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveUi(patch) {
    try { localStorage.setItem(UI_KEY, JSON.stringify({ ...loadUi(), ...patch })); } catch (e) { /* sem armazenamento: tudo bem */ }
  }

  const catalogNames = () => CATALOG.map((e) => e.nome);
  // leitor de valores de um jogo: já considera edições manuais; "preco" vem do arquivo de valores pagos
  const getFor = (name) => (key) => (key === 'preco' ? paidOf(name) : getValue(name, key));
  const filterOf = (key) => filters.find((f) => f.key === key);

  function applyFilters() {
    const names = catalogNames();
    const ok = Fl.filterNames(names, getFor, filters, query);
    cards.forEach((card, name) => { card.hidden = !ok.has(name); });
    const ativos = filters.some((f) => Fl.isActive(Fl.byKey[f.key], f.state));
    ui.count.textContent = ok.size === names.length ? names.length + ' jogos' : ok.size + ' de ' + names.length + ' jogos';
    ui.clear.hidden = !(ativos || query);
    ui.empty.hidden = ok.size > 0;
    renderChips();
  }

  function clearAll() {
    closePop(true);
    filters = [];
    query = '';
    ui.search.value = '';
    applyFilters();
  }

  // ---- tamanho das capas
  function setSize(px, persist) {
    const g = ui.gallery;
    g.style.setProperty('--cover-size', px + 'px');
    g.classList.toggle('size-s', px < 170); // sem resumo/preço: só capa e nome
    g.classList.toggle('size-xs', px < 115); // só a capa (nome no tooltip)
    ui.sizeOut.textContent = px + ' px';
    ui.size.value = String(px);
    if (persist) saveUi({ size: px });
  }

  // ---- chips dos filtros ativos
  function renderChips() {
    ui.chips.replaceChildren();
    filters.forEach((f) => {
      const c = Fl.byKey[f.key];
      const chip = el('div', 'chip' + (Fl.isActive(c, f.state) ? '' : ' vazio'));
      chip.dataset.key = f.key;
      const main = el('button', 'chip-main');
      main.type = 'button';
      main.appendChild(el('b', '', c.label + ': '));
      main.appendChild(document.createTextNode(Fl.summary(c, f.state)));
      main.addEventListener('click', () => (pop && pop.id === f.key ? closePop() : openFilterPop(f.key)));
      const x = el('button', 'chip-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remover filtro ' + c.label);
      x.addEventListener('click', () => removeFilter(f.key));
      chip.append(main, x);
      ui.chips.appendChild(chip);
    });
    if (pop) positionPop();
  }

  function removeFilter(key) {
    if (pop && pop.id === key) closePop(true);
    filters = filters.filter((f) => f.key !== key);
    applyFilters();
  }

  // ---- popovers (menu de critérios e editor de cada filtro)
  function openPop(id, node, anchorEl, anchorKey) {
    closePop();
    node.classList.add('tb-pop');
    node.setAttribute('role', 'dialog');
    document.body.appendChild(node);
    pop = { id, node, anchorEl, anchorKey };
    if (anchorEl) anchorEl.setAttribute('aria-expanded', 'true');
    positionPop();
    // o popover é fixo na tela: se a barra está perto do rodapé (celular), rola a página para sobrar espaço
    const anchor = anchorKey ? ui.chips.querySelector('.chip[data-key="' + anchorKey + '"]') : anchorEl;
    if (anchor) {
      const falta = 320 - (window.innerHeight - anchor.getBoundingClientRect().bottom);
      if (falta > 0) { window.scrollBy(0, falta); positionPop(); }
    }
    const first = node.querySelector('input:not([type=hidden]), button');
    if (first) first.focus({ preventScroll: true });
  }

  function positionPop() {
    if (!pop) return;
    const anchor = pop.anchorKey ? ui.chips.querySelector('.chip[data-key="' + pop.anchorKey + '"]') : pop.anchorEl;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const n = pop.node;
    n.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 16) + 'px';
    const left = Math.max(8, Math.min(r.left, window.innerWidth - n.offsetWidth - 8));
    n.style.left = left + 'px';
    n.style.top = r.bottom + 6 + 'px';
  }

  /** `limpaVazio`: remove o filtro se ficou sem valor (ex.: abriu e fechou sem escolher nada). */
  function closePop(skipCleanup) {
    if (!pop) return;
    const { id, node, anchorEl } = pop;
    pop = null;
    node.remove();
    if (anchorEl) anchorEl.setAttribute('aria-expanded', 'false');
    const f = filterOf(id);
    if (!skipCleanup && f && !Fl.isActive(Fl.byKey[id], f.state)) {
      filters = filters.filter((x) => x.key !== id);
      applyFilters();
    }
  }

  function openMenu() {
    const box = el('div', 'pop-menu');
    box.appendChild(el('div', 'pop-title', 'Filtrar por'));
    Fl.CRITERIA.forEach((c) => {
      const b = el('button', '', c.label);
      b.type = 'button';
      const active = filterOf(c.key) && Fl.isActive(c, filterOf(c.key).state);
      if (active) b.appendChild(el('span', 'em-uso', '✓'));
      b.addEventListener('click', () => {
        if (!filterOf(c.key)) filters.push({ key: c.key, state: Fl.emptyState(c) });
        renderChips();
        openFilterPop(c.key);
      });
      box.appendChild(b);
    });
    openPop('__menu', box, ui.add);
  }

  function parseNum(raw) {
    const n = parseFloat(String(raw).trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function openFilterPop(key) {
    const c = Fl.byKey[key];
    const f = filterOf(key);
    const names = catalogNames();
    const box = el('div', 'pop-body');
    box.setAttribute('aria-label', 'Filtro: ' + c.label);
    box.appendChild(el('div', 'pop-title', c.label));
    const changed = () => applyFilters();

    if (c.type === 'range') {
      const b = Fl.boundsFor(c, names, getFor);
      const row = el('div', 'pop-range');
      const mk = (field, ph) => {
        const i = el('input', 'pop-input');
        i.type = 'text';
        i.inputMode = 'decimal'; // aceita "8,5" e "8.5"
        i.placeholder = ph;
        i.setAttribute('aria-label', field === 'min' ? 'Mínimo' : 'Máximo');
        i.value = f.state[field] == null ? '' : String(f.state[field]).replace('.', ',');
        i.addEventListener('input', () => { f.state[field] = parseNum(i.value); changed(); });
        return i;
      };
      row.append(mk('min', b.min == null ? 'mín.' : 'mín. ' + String(b.min).replace('.', ',')), el('span', '', '–'), mk('max', b.max == null ? 'máx.' : 'máx. ' + String(b.max).replace('.', ',')));
      box.appendChild(row);
      if (c.hint) box.appendChild(el('div', 'pop-hint', c.hint + '.'));
      if (b.min == null) box.appendChild(el('div', 'pop-hint', 'Nenhum jogo tem este dado ainda.'));
    } else if (c.type === 'bool') {
      const seg = el('div', 'pop-seg');
      [[true, 'Sim'], [false, 'Não']].forEach(([val, label]) => {
        const b = el('button', f.state.value === val ? 'on' : '', label);
        b.type = 'button';
        b.addEventListener('click', () => {
          f.state.value = f.state.value === val ? null : val; // clicar de novo desmarca
          seg.querySelectorAll('button').forEach((x, i) => x.classList.toggle('on', f.state.value === [true, false][i]));
          changed();
        });
        seg.appendChild(b);
      });
      box.appendChild(seg);
    } else {
      const opts = Fl.optionsFor(c, names, getFor);
      if (c.lista) {
        const seg = el('div', 'pop-seg');
        [['any', 'Qualquer um'], ['all', 'Todos']].forEach(([mode, label]) => {
          const b = el('button', f.state.mode === mode ? 'on' : '', label);
          b.type = 'button';
          b.addEventListener('click', () => {
            f.state.mode = mode;
            seg.querySelectorAll('button').forEach((x, i) => x.classList.toggle('on', f.state.mode === ['any', 'all'][i]));
            changed();
          });
          seg.appendChild(b);
        });
        box.appendChild(seg);
      }
      let rows = [];
      if (opts.length > 8) {
        const s = el('input', 'pop-input');
        s.type = 'search';
        s.placeholder = 'Buscar…';
        s.setAttribute('aria-label', 'Buscar opção');
        s.style.width = '100%';
        s.addEventListener('input', () => rows.forEach(({ node, text }) => { node.hidden = !Fl.plain(text).includes(Fl.plain(s.value)); }));
        box.appendChild(s);
      }
      const listBox = el('div', 'pop-list');
      if (!opts.length) listBox.appendChild(el('div', 'pop-hint', 'Nenhum jogo tem este dado ainda.'));
      opts.forEach((o) => {
        const lab = el('label', 'pop-opt' + (o.count ? '' : ' zero'));
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = f.state.values.includes(o.value);
        cb.addEventListener('change', () => {
          f.state.values = cb.checked ? [...f.state.values, o.value] : f.state.values.filter((v) => v !== o.value);
          changed();
        });
        lab.append(cb, el('span', '', o.value), el('span', 'count', String(o.count)));
        listBox.appendChild(lab);
        rows.push({ node: lab, text: o.value });
      });
      box.appendChild(listBox);
    }

    const foot = el('div', 'pop-foot');
    const rm = el('button', 'link-btn', 'Remover filtro');
    rm.type = 'button';
    rm.addEventListener('click', () => removeFilter(key));
    foot.appendChild(rm);
    box.appendChild(foot);

    openPop(key, box, null, key);
  }

  function buildToolbar() {
    const bar = document.getElementById('toolbar');
    ui = { bar, gallery: document.getElementById('gallery'), empty: document.getElementById('sem-resultados') };

    ui.search = el('input', 'tb-search');
    ui.search.type = 'search';
    ui.search.placeholder = 'Buscar jogo pelo nome…';
    ui.search.setAttribute('aria-label', 'Buscar jogo pelo nome');
    ui.search.addEventListener('input', () => { query = ui.search.value; applyFilters(); });

    ui.add = el('button', 'tb-btn', '＋ Filtro');
    ui.add.type = 'button';
    ui.add.setAttribute('aria-haspopup', 'dialog');
    ui.add.setAttribute('aria-expanded', 'false');
    ui.add.addEventListener('click', () => (pop && pop.id === '__menu' ? closePop() : openMenu()));

    const sizeLabel = el('label', 'tb-size');
    sizeLabel.appendChild(el('span', '', 'Capas'));
    ui.size = el('input');
    ui.size.type = 'range';
    ui.size.min = SIZE.min; ui.size.max = SIZE.max; ui.size.step = SIZE.step;
    ui.size.setAttribute('aria-label', 'Tamanho das capas');
    ui.size.addEventListener('input', () => setSize(Number(ui.size.value), true));
    ui.sizeOut = el('output');
    sizeLabel.append(ui.size, ui.sizeOut);

    ui.count = el('span', 'tb-count');
    ui.count.setAttribute('aria-live', 'polite');
    ui.clear = el('button', 'link-btn', 'Limpar filtros');
    ui.clear.type = 'button';
    ui.clear.hidden = true;
    ui.clear.addEventListener('click', clearAll);

    const row = el('div', 'tb-row');
    row.append(ui.search, ui.add, sizeLabel, ui.count, ui.clear);
    if (data.mode === 'cloud') {
      ui.sync = el('span', 'tb-sync');
      ui.sync.setAttribute('role', 'status');
      row.appendChild(ui.sync);
      data.onStatus(showSyncStatus);
      row.appendChild(signOutButton());
    }
    ui.chips = el('div', 'tb-chips');
    bar.replaceChildren(row, ui.chips);
    bar.hidden = false;
    document.getElementById('sem-resultados-limpar').addEventListener('click', clearAll);

    const saved = Number(loadUi().size);
    const inicial = saved >= SIZE.min && saved <= SIZE.max ? saved : window.innerWidth < 600 ? 150 : 240;
    setSize(inicial, false);

    document.addEventListener('mousedown', (e) => {
      if (pop && !pop.node.contains(e.target) && !e.target.closest('.chip, .tb-add, .tb-btn')) closePop();
    });
    window.addEventListener('resize', () => pop && positionPop());
    window.addEventListener('scroll', () => pop && positionPop(), { passive: true });
    toolbarReady = true;
  }

  // ------------------------------------------------------------------ galeria
  function renderStats() {
    const total = document.getElementById('total-pago');
    const count = document.getElementById('games-count');
    const valores = CATALOG.map((e) => paidOf(e.nome)).filter((v) => v !== null);
    if (!valores.length) { total.textContent = '—'; count.textContent = '—'; return; }
    total.textContent = valores.reduce((s, v) => s + v, 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    count.textContent = valores.length;
  }

  function renderGallery() {
    const gallery = document.getElementById('gallery');
    if (!CATALOG.length) {
      const aviso = document.getElementById('aviso-catalogo');
      if (data.mode === 'cloud') {
        aviso.textContent = 'Nenhum jogo na nuvem para esta conta. Rode "npm run nuvem -- enviar" no seu computador e confira se o e-mail foi liberado no PASSO FINAL do supabase/schema.sql (docs/NUVEM.md).';
        if (data.signOut) { aviso.appendChild(document.createTextNode(' ')); aviso.appendChild(signOutButton()); }
      }
      aviso.style.display = 'block';
      return;
    }
    buildToolbar();
    // arquivo ausente, ou presente mas sem nenhuma coleta feita ainda
    const temDados = DETAILS && Object.values(DETAILS).some((r) => r._atualizadoEm);
    if (!temDados) {
      const av = document.getElementById('aviso-detalhes');
      if (data.mode === 'cloud') av.textContent = 'Detalhes ainda não coletados. Rode npm run sync no seu computador: o resultado vai para a nuvem.';
      av.style.display = 'block';
    }

    CATALOG.forEach((entry) => {
      const game = { name: entry.nome, image: entry.imagem };
      const card = el('div', 'game-card');
      card.tabIndex = 0;
      card.title = game.name; // com capas muito pequenas o nome some do card: fica no tooltip
      cards.set(game.name, card);
      card.addEventListener('click', () => openModal(game));
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') openModal(game); });

      const wrapper = el('div', 'image-wrapper');
      const img = el('img');
      img.alt = game.name;
      img.onerror = function () { img.replaceWith(el('div', 'no-image', '🎲')); }; // só a imagem: o selo de expansão continua
      if (game.image) { img.src = game.image; wrapper.appendChild(img); } else wrapper.appendChild(el('div', 'no-image', '🎲'));
      const badge = el('div', 'exp-badge');
      badge.append(el('span', 'exp-full', 'Expansão'), el('span', 'exp-short', '＋'));
      badge.hidden = true;
      wrapper.appendChild(badge);

      const info = el('div', 'game-info');
      info.appendChild(el('div', 'game-name', game.name));
      const rel = el('div', 'game-rel');
      rel.hidden = true;
      info.appendChild(rel);
      relSlots.set(game.name, { badge, rel });

      const slot = el('div');
      metaSlots.set(game.name, slot);
      info.appendChild(slot);
      refreshCard(game.name);

      const prices = el('div', 'price-section');
      priceSlots.set(game.name, prices);
      info.appendChild(prices);
      refreshCard(game.name);

      card.appendChild(wrapper);
      card.appendChild(info);
      gallery.appendChild(card);
    });
    applyFilters();
  }

  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (pop) closePop(); else closeModal(); } });

  // ----------------------------------------------------------- nuvem: status, sair, mudanças de outros aparelhos
  const SYNC_TEXT = { ok: '☁ Sincronizado', saving: '☁ Salvando…', error: '⚠ Não salvou (tentando de novo)', offline: '⚠ Sem conexão' };
  function showSyncStatus(s, detail) {
    if (!ui.sync) return;
    ui.sync.textContent = SYNC_TEXT[s] || '';
    ui.sync.dataset.state = s;
    ui.sync.title = detail || (data.email ? 'Conectado como ' + data.email : '');
  }
  function signOutButton() {
    const b = el('button', 'link-btn', 'Sair');
    b.type = 'button';
    b.title = data.email ? 'Conectado como ' + data.email : '';
    b.addEventListener('click', () => data.signOut());
    return b;
  }

  function afterRemoteChange(name) {
    refreshCard(name);
    const b = baseOf(name);
    if (b) refreshCard(b);
    renderStats();
    if (toolbarReady) applyFilters();
  }
  function listenRemote() {
    data.onRemoteEdit((name) => { // `edits` é o mesmo objeto da fonte de dados, que já foi atualizado; só falta redesenhar
      afterRemoteChange(name);
      CATALOG.forEach((e) => { if (baseOf(e.nome) === name) refreshCard(e.nome); });
    });
    data.onRemoteGame((name) => afterRemoteChange(name));
  }

  // Quem usava a galeria antes da nuvem tem edições no navegador (modo local). Oferece levá-las para a nuvem, uma vez.
  const LEGACY_KEY = 'bg_edicoes_v1';
  const LEGACY_DONE = 'bg_edicoes_v1_migrada';
  function offerLegacyImport() {
    if (data.mode !== 'cloud') return;
    let legacy = {};
    try { if (localStorage.getItem(LEGACY_DONE)) return; legacy = JSON.parse(localStorage.getItem(LEGACY_KEY)) || {}; } catch (e) { return; }
    const nomes = Object.keys(legacy).filter((n) => CATALOG.some((c) => c.nome === n) && legacy[n] && Object.keys(legacy[n]).length);
    if (!nomes.length) return;
    const box = el('div', 'aviso-detalhes');
    box.style.display = 'block';
    box.setAttribute('role', 'status');
    box.append(document.createTextNode(`Encontrei edições de ${nomes.length} jogo(s) salvas neste navegador antes da nuvem. `));
    const marcar = () => { try { localStorage.setItem(LEGACY_DONE, '1'); } catch (e) { /* sem armazenamento */ } };
    const yes = el('button', 'btn', 'Enviar para a nuvem');
    yes.type = 'button';
    yes.addEventListener('click', () => {
      for (const n of nomes) {
        edits[n] = { ...legacy[n], ...(edits[n] || {}) }; // o que já está na nuvem vence
        data.saveEdit(n, edits[n]);
        refreshCard(n);
      }
      marcar(); renderStats(); if (toolbarReady) applyFilters();
      box.textContent = `✔ ${nomes.length} jogo(s) enviados para a nuvem.`;
      setTimeout(() => box.remove(), 4000);
    });
    const no = el('button', 'link-btn', 'Ignorar');
    no.type = 'button';
    no.addEventListener('click', () => { marcar(); box.remove(); });
    box.append(yes, document.createTextNode(' '), no);
    document.querySelector('.scroll-hint').after(box);
  }

  async function boot() {
    try {
      data = await window.BGData.init();
    } catch (e) {
      const erro = el('div', 'aviso-detalhes');
      erro.style.display = 'block';
      erro.append(document.createTextNode('Não consegui carregar a coleção: ' + e.message + ' '));
      const b = el('button', 'link-btn', 'Tentar de novo');
      b.type = 'button';
      b.addEventListener('click', () => location.reload());
      erro.appendChild(b);
      document.querySelector('.scroll-hint').after(erro);
      return;
    }
    CATALOG = data.catalog;
    DETAILS = data.details;
    PAID = data.paid;
    edits = data.edits;
    renderStats();
    renderGallery();
    listenRemote();
    offerLegacyImport();
  }
  document.addEventListener('DOMContentLoaded', boot);
})();

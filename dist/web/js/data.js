/**
 * Fonte de dados da galeria — duas opções com a mesma interface (window.BGData.init()):
 *
 *   nuvem (Supabase)  quando web/config.js tem URL + chave pública. Login, jogos e capas vêm do Supabase, as edições
 *                     são gravadas lá e aparecem em todos os aparelhos (tempo real + recarga ao voltar para a aba).
 *   local             sem config: lê data/*.js e guarda as edições no navegador (localStorage), como antes.
 *
 * init() -> { mode, catalog:[{nome,imagem}], details:{nome:ficha}|null, paid:{jogos}, edits:{nome:{campo:valor}},
 *             saveEdit(nome, obj|null), onRemoteEdit(cb), onRemoteGame(cb), onStatus(cb), signOut()|null, email }
 * Textos vindos do servidor nunca viram HTML (a interface usa textContent).
 */
(function () {
  'use strict';

  const LOCAL_EDIT_KEY = 'bg_edicoes_v1';

  function loadScript(src) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false); // arquivo ausente: a página avisa em vez de quebrar
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------------------------ modo local
  async function initLocal() {
    for (const f of ['data/games_catalog.js', 'data/game_details.js', 'data/paid.js']) await loadScript(f);
    const read = () => { try { return JSON.parse(localStorage.getItem(LOCAL_EDIT_KEY)) || {}; } catch (e) { return {}; } };
    const edits = read();
    return {
      mode: 'local',
      catalog: window.GAMES_CATALOG || [],
      details: (window.GAME_DETAILS && window.GAME_DETAILS.jogos) || null,
      paid: window.PAID_DATA || { jogos: {} },
      edits,
      saveEdit(nome, obj) {
        if (obj && Object.keys(obj).length) edits[nome] = obj; else delete edits[nome];
        try { localStorage.setItem(LOCAL_EDIT_KEY, JSON.stringify(edits)); } catch (e) { /* sem armazenamento: vale só nesta sessão */ }
      },
      onRemoteEdit() {}, onRemoteGame() {}, onStatus() {},
      signOut: null, email: null,
    };
  }

  // ------------------------------------------------------------------ tela de login
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function loginScreen(sb) {
    return new Promise((resolve) => {
      const back = el('div', 'login-backdrop');
      const box = el('form', 'login-box');
      box.setAttribute('aria-labelledby', 'login-title');
      const title = el('h2', '', '🎲 Board Games');
      title.id = 'login-title';
      const sub = el('p', 'login-sub', 'Entre para ver sua coleção.');
      const email = el('input'); email.type = 'email'; email.required = true; email.autocomplete = 'username'; email.placeholder = 'E-mail'; email.setAttribute('aria-label', 'E-mail');
      const pass = el('input'); pass.type = 'password'; pass.autocomplete = 'current-password'; pass.placeholder = 'Senha'; pass.setAttribute('aria-label', 'Senha');
      const msg = el('div', 'login-msg'); msg.setAttribute('role', 'status');
      const go = el('button', 'btn', 'Entrar'); go.type = 'submit';
      const link = el('button', 'link-btn', 'Prefiro receber um link por e-mail'); link.type = 'button';
      box.append(title, sub, email, pass, msg, go, link);
      back.appendChild(box);
      document.body.appendChild(back);
      email.focus();

      const erro = (t) => { msg.textContent = t; msg.classList.add('erro'); };
      const info = (t) => { msg.textContent = t; msg.classList.remove('erro'); };

      box.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (!pass.value) { erro('Digite a senha (ou peça o link por e-mail).'); return; }
        go.disabled = true; info('Entrando…');
        const { data, error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        go.disabled = false;
        if (error || !data.session) {
          erro(/invalid login/i.test(error && error.message) ? 'E-mail ou senha incorretos.' : 'Não foi possível entrar: ' + ((error && error.message) || 'tente de novo.'));
          return;
        }
        back.remove();
        resolve(data.session);
      });

      link.addEventListener('click', async () => {
        if (!email.value.trim()) { erro('Digite seu e-mail primeiro.'); email.focus(); return; }
        link.disabled = true; info('Enviando…');
        const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.href.split('#')[0] } });
        link.disabled = false;
        if (error) erro('Não foi possível enviar o link: ' + error.message);
        else info('Se esse e-mail tem acesso, o link chegou na caixa de entrada. Abra-o neste aparelho.');
      });
    });
  }

  // ------------------------------------------------------------------ modo nuvem
  async function initCloud(cfg) {
    if (!(await loadScript('web/vendor/supabase.js')) || !window.supabase) throw new Error('Não consegui carregar a biblioteca do Supabase (web/vendor/supabase.js).');
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

    let { data: { session } } = await sb.auth.getSession();
    while (!session) session = await loginScreen(sb);
    sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.reload(); });

    const capaUrl = (capa) => (capa ? `${cfg.supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/capas/${encodeURIComponent(capa)}` : '');

    async function fetchAll(table, columns, order) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        let q = sb.from(table).select(columns);
        if (order) q = q.order(order);
        const { data, error } = await q.range(from, from + 999);
        if (error) throw new Error(`${table}: ${error.message}`);
        out.push(...data);
        if (data.length < 1000) return out;
      }
    }

    const gameRows = await fetchAll('games', 'nome,ordem,capa,detalhes,atualizado_em', 'ordem');
    const editRows = await fetchAll('game_edits', 'nome,edits');

    const catalog = gameRows.map((r) => ({ nome: r.nome, imagem: capaUrl(r.capa) }));
    const details = {};
    let lastStamp = '';
    for (const r of gameRows) { details[r.nome] = r.detalhes || {}; if (r.atualizado_em > lastStamp) lastStamp = r.atualizado_em; }
    const edits = {};
    for (const r of editRows) if (r.edits && Object.keys(r.edits).length) edits[r.nome] = r.edits;

    const editCbs = [];
    const gameCbs = [];
    const statusCbs = [];
    let status = 'ok';
    const setStatus = (s, detail) => { status = s; statusCbs.forEach((cb) => cb(s, detail)); };

    // --- gravação das edições (fila: nunca perde uma edição; se a rede cair, tenta de novo)
    const pending = new Map();
    let flushing = false;
    let retry = null;
    async function flush() {
      if (flushing) return;
      flushing = true;
      clearTimeout(retry);
      try {
        while (pending.size) {
          const [nome, obj] = pending.entries().next().value;
          const res = obj && Object.keys(obj).length
            ? await sb.from('game_edits').upsert({ nome, edits: obj, atualizado_em: new Date().toISOString() })
            : await sb.from('game_edits').delete().eq('nome', nome);
          if (res.error) throw new Error(res.error.message);
          if (pending.get(nome) === obj) pending.delete(nome);
        }
        setStatus('ok');
      } catch (e) {
        setStatus('error', e.message);
        retry = setTimeout(flush, 8000);
      } finally {
        flushing = false;
      }
    }
    window.addEventListener('beforeunload', (e) => { if (pending.size) { e.preventDefault(); e.returnValue = ''; } });

    // --- mudanças vindas de outros aparelhos
    function applyRemoteEdit(nome, obj) {
      if (pending.has(nome)) return; // temos uma edição nossa ainda por gravar: ela vence
      const novo = obj && Object.keys(obj).length ? obj : null;
      if (JSON.stringify(edits[nome] || null) === JSON.stringify(novo)) return;
      if (novo) edits[nome] = novo; else delete edits[nome];
      editCbs.forEach((cb) => cb(nome, novo));
    }
    function applyRemoteGame(nome, row) {
      if (row === null) return; // jogo removido: aparece na próxima abertura
      const antes = JSON.stringify(details[nome] || null);
      details[nome] = row.detalhes || {};
      if (JSON.stringify(details[nome]) !== antes) gameCbs.forEach((cb) => cb(nome, details[nome]));
    }

    try {
      sb.channel('bg-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_edits' }, (p) => {
          const nome = (p.new && p.new.nome) || (p.old && p.old.nome);
          if (nome) applyRemoteEdit(nome, p.eventType === 'DELETE' ? null : p.new.edits);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, (p) => {
          if (p.new && p.new.nome) applyRemoteGame(p.new.nome, p.new);
        })
        .subscribe();
    } catch (e) { /* sem tempo real: a recarga periódica abaixo cobre */ }

    // --- recarga ao voltar para a aba e a cada minuto (cobre tempo real desligado ou conexão perdida)
    async function refresh() {
      try {
        const rows = await fetchAll('game_edits', 'nome,edits');
        const vistos = new Set();
        for (const r of rows) { vistos.add(r.nome); applyRemoteEdit(r.nome, r.edits); }
        for (const nome of Object.keys(edits)) if (!vistos.has(nome)) applyRemoteEdit(nome, null);
        const { data, error } = await sb.from('games').select('atualizado_em').order('atualizado_em', { ascending: false }).limit(1);
        if (!error && data[0] && data[0].atualizado_em > lastStamp) {
          lastStamp = data[0].atualizado_em;
          for (const r of await fetchAll('games', 'nome,detalhes', 'ordem')) applyRemoteGame(r.nome, r);
        }
        if (!pending.size) setStatus('ok');
      } catch (e) { if (!pending.size) setStatus('offline', e.message); }
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
    window.addEventListener('focus', refresh);
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);

    return {
      mode: 'cloud',
      catalog, details, paid: { jogos: {} }, edits,
      email: session.user && session.user.email,
      saveEdit(nome, obj) { pending.set(nome, obj && Object.keys(obj).length ? JSON.parse(JSON.stringify(obj)) : null); setStatus('saving'); flush(); }, // cópia: o app continua mexendo no objeto dele
      onRemoteEdit: (cb) => editCbs.push(cb),
      onRemoteGame: (cb) => gameCbs.push(cb),
      onStatus: (cb) => { statusCbs.push(cb); cb(status); },
      refresh,
      signOut: () => sb.auth.signOut(),
    };
  }

  window.BGData = {
    init() {
      const cfg = window.BG_CONFIG || {};
      return cfg.supabaseUrl && cfg.supabaseAnonKey ? initCloud(cfg) : initLocal();
    },
  };
})();

// Telas extras: partida no mesmo aparelho (com Máquina), impressão de cartas e o mini game.
import { createMatch, BOT_LEVELS } from './match.js';
import { listDeviceThemes, deviceCards, drawDeviceCard } from './local.js';
import { createMiniGame } from './minigame.js';
import { normalize } from './shared/matching.js';

const ready = new Promise((resolve) => {
  if (window.PerfilApp) resolve(window.PerfilApp);
  else document.addEventListener('perfil:ready', () => resolve(window.PerfilApp), { once: true });
});

ready.then((P) => {
  const { $, $$, esc, toast, go, cardHtml, confetti, catColor, avatarColor } = P;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function fillThemeSelects() {
    const themes = listDeviceThemes().filter((t) => t.cards > 0);
    for (const sel of [$('#localTheme'), $('#printTheme')]) {
      const value = sel.value;
      sel.innerHTML = '<option value="">Todos</option>' + themes.map((t) => `<option value="${esc(t.name)}">${esc(t.emoji)} ${esc(t.name)} (${t.cards})</option>`).join('');
      sel.value = value;
    }
  }

  // ======================= partida no aparelho =======================

  const setup = { players: [{ name: P.state.user?.name || 'Você' }, { name: BOT_LEVELS.medio.names[0], bot: 'medio' }] };
  let match = null;
  let busy = false;
  let lastHuman = null;
  let handoffFor = null;

  function renderSetup() {
    $('#setupPlayers').innerHTML = setup.players
      .map((p, i) => `<li>
        <span class="avatar" style="background:${p.bot ? '#6b6474' : avatarColor(p.name)}">${p.bot ? '🤖' : esc(p.name[0]?.toUpperCase() ?? '?')}</span>
        <span class="nm">${esc(p.name)} ${p.bot ? `<span class="tag">Máquina ${esc(BOT_LEVELS[p.bot].label.toLowerCase())}</span>` : ''}</span>
        <button class="btn small" data-remove="${i}" aria-label="Remover">✕</button>
      </li>`)
      .join('');
    $('#startLocalBtn').disabled = setup.players.length < 2;
    $('#startLocalBtn').textContent = setup.players.length < 2 ? 'Adicione pelo menos 2 jogadores' : `Começar partida (${setup.players.length} jogadores)`;
  }

  $('#setupPlayers').addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    setup.players.splice(Number(b.dataset.remove), 1);
    renderSetup();
  });
  $('#addHumanForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#humanName').value.trim().slice(0, 20);
    if (!name) return toast('Digite o nome do jogador.', 'error');
    if (setup.players.length >= 8) return toast('No máximo 8 jogadores.', 'error');
    setup.players.push({ name });
    $('#humanName').value = '';
    renderSetup();
  });
  $('#addBotBtn').addEventListener('click', () => {
    if (setup.players.length >= 8) return toast('No máximo 8 jogadores.', 'error');
    const level = $('#botLevel').value;
    const used = setup.players.filter((p) => p.bot).length;
    const names = BOT_LEVELS[level].names;
    setup.players.push({ name: names[used % names.length] + (used >= names.length ? ` ${used + 1}` : ''), bot: level });
    renderSetup();
  });

  $('#multiTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    $$('#multiTabs button').forEach((x) => x.classList.toggle('on', x === b));
    const tab = b.dataset.tab;
    const local = tab === 'local';
    $('#onlineArea').hidden = tab !== 'online';
    if ($('#btArea')) $('#btArea').hidden = tab !== 'bluetooth';
    $('#localSetup').hidden = !local || Boolean(match);
    $('#localMatch').hidden = !local || !match;
    // A sala em rede (internet ou Bluetooth) aparece nas abas de rede.
    $('#roomView').hidden = local || !P.state.room;
    document.dispatchEvent(new CustomEvent('perfil:tab', { detail: tab }));
  });

  $('#startLocalBtn').addEventListener('click', () => {
    try {
      match = createMatch({
        players: setup.players,
        rounds: Number($('#localRounds').value),
        theme: $('#localTheme').value,
        category: $('#localCategory').value,
      });
    } catch (err) {
      return toast(err.message, 'error');
    }
    lastHuman = null;
    handoffFor = null;
    $('#localSetup').hidden = true;
    $('#localMatch').hidden = false;
    renderMatch();
  });

  const humans = () => setup.players.filter((p) => !p.bot).length;

  function renderMatch() {
    if (!match) return;
    const v = match.view();
    const cur = match.current();
    const curIsBot = cur && match.isBot(cur.id);
    // Entre pessoas diferentes, pede para passar o celular (evita alguém jogar na vez do outro).
    if (v.state === 'playing' && !curIsBot && humans() > 1 && lastHuman && lastHuman !== cur.id && handoffFor !== cur.id) {
      handoffFor = cur.id;
      $('#localMatch').innerHTML = `<div class="panel handoff">
          <div class="handoff-avatar" style="background:${avatarColor(cur.name)}">${esc(cur.name[0]?.toUpperCase() ?? '?')}</div>
          <h2>Vez de ${esc(cur.name)}</h2>
          <p class="muted">Passe o celular para ${esc(cur.name)}.</p>
          <button class="btn primary big-btn" id="handoffBtn">Estou pronto</button>
        </div>`;
      $('#handoffBtn').addEventListener('click', renderMatch);
      return;
    }

    const players = `<ul class="players">${[...v.players].sort((a, b) => b.score - a.score).map((p) => `
        <li class="${p.id === v.turnPlayerId ? 'turn' : ''}">
          <span class="avatar" style="background:${match.isBot(p.id) ? '#6b6474' : avatarColor(p.name)}">${match.isBot(p.id) ? '🤖' : esc(p.name[0]?.toUpperCase() ?? '?')}</span>
          <span class="nm">${esc(p.name)}</span><span class="sc">${p.score}</span>
        </li>`).join('')}</ul>`;

    let action;
    if (v.state === 'playing') {
      action = curIsBot
        ? `<div class="turn-banner bot"><span>🤖 Vez de ${esc(cur.name)}</span><span class="thinking">pensando<i>.</i><i>.</i><i>.</i></span></div>`
        : `<div class="turn-banner mine"><span>Sua vez, ${esc(cur.name)}!</span><span>Rodada ${v.round}/${v.settings.rounds}</span></div>
           <form class="panel" id="lmGuessForm">
             <div class="muted">Valendo <b>${v.potentialPoints}</b> pontos</div>
             <div class="guess-form" style="margin-top:8px"><input id="lmGuess" placeholder="Seu palpite…" autocomplete="off" maxlength="80" /><button class="btn primary">Chutar</button></div>
             <div class="actions"><button type="button" class="btn" id="lmPass">Pedir mais uma dica</button></div>
           </form>`;
    } else {
      const r = v.lastResult;
      const winner = v.players.find((p) => p.id === r?.winnerId);
      const final = v.state === 'finished';
      const champ = [...v.players].sort((a, b) => b.score - a.score)[0];
      action = `<div class="panel result ${winner ? 'won' : 'lost'}">
          <h3>${winner ? `${esc(winner.name)} acertou! +${r.points}` : 'Ninguém acertou'}</h3>
          <div class="muted">A resposta era</div>
          <div class="answer">${esc(r?.answer)}</div>
          ${final ? `<p>🏆 <b>${esc(champ.name)}</b> venceu com ${champ.score} pontos!</p>` : ''}
          <div class="challenge-end">
            <button class="btn primary wide" id="lmNext">${final ? 'Jogar de novo' : 'Próxima rodada'}</button>
            ${final ? '<button class="btn wide" id="lmSetup">Mudar jogadores</button>' : ''}
          </div>
        </div>`;
    }
    const card = v.state === 'playing' ? v.card : { ...v.card, clues: v.lastResult?.clues ?? v.card.clues };
    $('#localMatch').innerHTML = `<div class="board">
        ${cardHtml({ card, status: v.state === 'playing' ? 'playing' : 'done' }, { extraHints: [], highlightFrom: Math.max(0, v.revealed - 1) })}
        <div class="side">
          ${action}
          <div class="panel after-card"><h3>Placar</h3>${players}</div>
          <div class="panel after-card"><h3>Lances</h3><ul class="log">${[...v.log].reverse().map((l) => `<li class="${esc(l.type)}">${esc(l.text)}</li>`).join('')}</ul></div>
        </div>
      </div>`;

    $('#lmGuessForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('#lmGuess').value.trim();
      if (!text) return;
      act(() => match.guess(text), cur);
    });
    $('#lmPass')?.addEventListener('click', () => act(() => match.pass(), cur));
    $('#lmNext')?.addEventListener('click', () => {
      const r = v.state === 'finished' ? match.restart() : match.next();
      if (!r.ok) toast(r.error, 'error');
      handoffFor = null;
      renderMatch();
    });
    $('#lmSetup')?.addEventListener('click', () => {
      match = null;
      $('#localMatch').hidden = true;
      $('#localSetup').hidden = false;
      renderSetup();
    });
    $('#lmGuess')?.focus();

    if (v.state === 'playing' && curIsBot) botTurn();
  }

  function act(fn, player) {
    if (busy) return;
    const before = match.view();
    const r = fn();
    if (!r.ok) return toast(r.error, 'error');
    if (!match.isBot(player.id)) lastHuman = player.id;
    const after = match.view();
    if (r.correct && !match.isBot(player.id)) confetti();
    else if (r.correct === false && before.state === 'playing') toast(`${player.name} errou. Mais uma dica aberta!`);
    if (after.state !== 'playing') handoffFor = null;
    renderMatch();
  }

  async function botTurn() {
    if (busy) return;
    busy = true;
    const player = match.current();
    await sleep(1100 + Math.random() * 900);
    if (!match || match.current()?.id !== player.id) {
      busy = false;
      return;
    }
    const move = match.botMove();
    busy = false;
    if (move.type === 'guess') {
      toast(`🤖 ${player.name} chutou: "${move.text}"`);
      act(() => match.guess(move.text), player);
    } else {
      act(() => match.pass(), player);
    }
  }

  // ======================= impressão =======================

  function buildPrint() {
    const theme = $('#printTheme').value;
    const count = Number($('#printCount').value);
    const answers = $('#printAnswers').value;
    const pool = deviceCards({ theme: theme || undefined });
    const cards = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
    if (!cards.length) {
      $('#printArea').innerHTML = '';
      $('#printInfo').textContent = 'Nenhuma carta para imprimir neste tema. Baixe cartas pela internet primeiro.';
      return 0;
    }
    const label = (slug) => P.CAT_LABEL[slug] ?? slug;
    const sheet = cards
      .map((c, i) => `<article class="print-card" style="--cat:${catColor(c.category)}">
          <header><span class="pc-num">#${i + 1}</span><span class="pc-cat">${esc(label(c.category))}</span><span class="pc-q">${esc(c.theme ?? '')}</span></header>
          <ol>${c.clues.map((cl) => `<li>${esc(cl)}</li>`).join('')}</ol>
          ${answers === 'card' ? `<footer><span class="pc-answer">Resposta: ${esc(c.answer)}</span></footer>` : ''}
        </article>`)
      .join('');
    const key = answers === 'sheet'
      ? `<section class="print-key"><h2>Gabarito</h2><ol>${cards.map((c) => `<li>${esc(c.answer)}</li>`).join('')}</ol></section>`
      : '';
    $('#printArea').innerHTML = `<div class="print-sheet">${sheet}</div>${key}`;
    $('#printInfo').textContent = `${cards.length} carta(s) prontas para imprimir (4 por folha A4).`;
    return cards.length;
  }

  async function printNow() {
    if (!$('#printArea').children.length && !buildPrint()) return;
    // No Android, usa a impressão nativa (plugin PerfilPrint); no navegador, a janela de impressão.
    const cap = window.Capacitor;
    const plugin = cap?.isNativePlatform?.() ? cap.registerPlugin?.('PerfilPrint') ?? cap.Plugins?.PerfilPrint : null;
    try {
      if (plugin?.print) await plugin.print({ name: 'Perfil IA - cartas' });
      else window.print();
    } catch {
      window.print();
    }
  }

  $('#printPreviewBtn').addEventListener('click', buildPrint);
  $('#printBtn').addEventListener('click', printNow);
  ['#printTheme', '#printCount', '#printAnswers'].forEach((s) => $(s).addEventListener('change', buildPrint));

  // ======================= mini game =======================

  let game = null;
  let mystery = null;
  let shown = 0;

  function miniStatus(s) {
    $('#miniOverlay').dataset.hud = '1';
    $('#miniWrap').querySelector('.mini-hud')?.remove();
    const hud = document.createElement('div');
    hud.className = 'mini-hud';
    hud.innerHTML = `<span>❤️ ${s.lives}</span><span><span class="coin">◆</span> ${s.coins}</span><span>💡 ${s.clues}/${mystery?.clues.length ? Math.min(10, mystery.clues.length) : 10}</span><span>⭐ ${s.score}</span>`;
    $('#miniWrap').appendChild(hud);
  }

  function showClue(n) {
    // Os 10 blocos mostram as dicas 11 a 20 da carta (as mais fáceis ficam para o fim da fase).
    const clues = mystery.clues.slice(-10);
    shown = n;
    $('#miniClue').innerHTML = `<b>Dica ${n}:</b> ${esc(clues[n - 1] ?? '')}`;
    $('#miniClue').classList.remove('pop');
    void $('#miniClue').offsetWidth;
    $('#miniClue').classList.add('pop');
  }

  function options() {
    const others = deviceCards({ category: mystery.category }).filter((c) => normalize(c.answer) !== normalize(mystery.answer));
    const picks = [...others].sort(() => Math.random() - 0.5).slice(0, 3).map((c) => c.answer);
    return [...picks, mystery.answer].sort(() => Math.random() - 0.5);
  }

  function askGuess(final) {
    game.pause();
    const opts = options();
    $('#miniOverlay').innerHTML = `<div class="mini-modal">
        <h3>${final ? '🏁 Chegou! Quem ou o que é?' : '💡 Chutar a resposta'}</h3>
        <p class="muted">${shown} dica(s) abertas · ${esc(P.CAT_LABEL[mystery.category] ?? mystery.category)}</p>
        <div class="mini-options">${opts.map((o) => `<button class="btn" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        ${final ? '' : '<button class="btn small" id="miniBack">Voltar a correr</button>'}
      </div>`;
    $('#miniOverlay').hidden = false;
    $('#miniOverlay').querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => answer(b.dataset.opt, final)));
    $('#miniBack')?.addEventListener('click', () => { $('#miniOverlay').hidden = true; game.resume(); });
  }

  function answer(opt, final) {
    const right = normalize(opt) === normalize(mystery.answer);
    const s = game.stats;
    if (right) {
      const bonus = Math.max(100, 600 - shown * 50);
      const total = s.score + bonus;
      saveBest(total);
      confetti();
      endScreen(`🎉 Acertou: ${esc(mystery.answer)}!`, `+${bonus} pontos pelo acerto com ${shown} dica(s). Total: <b>${total}</b>.`);
    } else if (final) {
      saveBest(s.score);
      endScreen('😅 Não foi dessa vez', `A resposta era <b>${esc(mystery.answer)}</b>. Pontos: <b>${s.score}</b>.`);
    } else {
      toast('Errou! Perdeu uma vida.', 'error');
      game.penalize();
      if (game.stats.lives > 0) { $('#miniOverlay').hidden = true; game.resume(); }
    }
  }

  const BEST = 'perfil.mini.best';
  function saveBest(score) {
    try { if (score > Number(localStorage.getItem(BEST) || 0)) localStorage.setItem(BEST, String(score)); } catch { /* sem armazenamento */ }
  }
  const best = () => { try { return Number(localStorage.getItem(BEST) || 0); } catch { return 0; } };

  function endScreen(title, text) {
    $('#miniOverlay').innerHTML = `<div class="mini-modal"><h3>${title}</h3><p>${text}</p><p class="muted">Recorde: ${best()}</p>
      <button class="btn primary" id="miniAgain">Jogar outra fase</button></div>`;
    $('#miniOverlay').hidden = false;
    $('#miniAgain').addEventListener('click', startMini);
  }

  function startMini() {
    mystery = drawDeviceCard({});
    if (!mystery) return toast('Nenhuma carta disponível.', 'error');
    shown = 0;
    $('#miniOverlay').hidden = true;
    $('#miniClue').innerHTML = `Carta misteriosa: <b>${esc(P.CAT_LABEL[mystery.category] ?? mystery.category)}</b>. Pule nos blocos <b>?</b> para ver as dicas!`;
    game.start({ seed: Math.floor(Math.random() * 1e9), clues: 10 });
  }

  function initMini() {
    if (game) return;
    game = createMiniGame({
      canvas: $('#miniCanvas'),
      onClue: showClue,
      onStatus: miniStatus,
      onFinish: (s) => (s.reachedFlag ? askGuess(true) : (saveBest(s.score), endScreen('💥 Fim de jogo', `A carta era <b>${esc(mystery.answer)}</b>. Pontos: <b>${s.score}</b>.`))),
    });
    game.drawIdle();
    $('#miniOverlay').innerHTML = `<div class="mini-modal"><h3>🏃 Corrida das Dicas</h3>
        <p>Use ◀ ▶ para andar e ⤒ para pular (no teclado: setas e espaço). Bata a cabeça nos blocos <b>?</b> para abrir dicas, pise nos borrões e chute a resposta.</p>
        <p class="muted">Recorde: ${best()}</p><button class="btn primary big-btn" id="miniGo">▶ Jogar</button></div>`;
    $('#miniOverlay').hidden = false;
    $('#miniGo').addEventListener('click', startMini);
    // Controles de toque: segurar o botão mantém a ação.
    $('#miniPad').querySelectorAll('[data-key]').forEach((b) => {
      const k = b.dataset.key;
      const on = (e) => { e.preventDefault(); game.press(k, true); b.classList.add('on'); };
      const off = (e) => { e.preventDefault(); game.press(k, false); b.classList.remove('on'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointerleave', off);
      b.addEventListener('pointercancel', off);
    });
  }

  $('#miniStartBtn').addEventListener('click', () => { initMini(); startMini(); });
  $('#miniGuessBtn').addEventListener('click', () => {
    if (!game?.running || !mystery) return toast('Comece uma fase primeiro.');
    askGuess(false);
  });

  // ======================= navegação =======================

  document.addEventListener('perfil:view', (e) => {
    const view = e.detail;
    if (view !== 'mini') game?.pause();
    if (view === 'multi') {
      fillThemeSelects();
      if (!match) renderSetup();
    }
    if (view === 'print') {
      fillThemeSelects();
      buildPrint();
    }
    if (view === 'mini') initMini();
  });
  fillThemeSelects();
  renderSetup();
});

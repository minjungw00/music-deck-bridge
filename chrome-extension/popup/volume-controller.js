'use strict';
(function (root) {
  const identity = player => player ? JSON.stringify([player.id, player.key, player.playerTrackId,
    player.mode === 'saved' ? player.artist : undefined]) : '';

  function bindPresentation(group, slider) {
    const touch = window.matchMedia?.('(hover: none)');
    let hovered = false, keyboard = false, pointer = null, leaveTimer, feedbackTimer;
    function update() {
      if (!slider.disabled && (touch?.matches || hovered || keyboard || pointer !== null)) {
        group.setAttribute('data-open', '');
      } else group.removeAttribute('data-open');
    }
    function restoreIcon() {
      if (feedbackTimer) clearTimeout(feedbackTimer);
      group.removeAttribute('data-adjusting');
    }
    function reset() {
      if (leaveTimer) clearTimeout(leaveTimer);
      hovered = keyboard = false;
      pointer = null;
      restoreIcon();
      update();
    }
    group.addEventListener('pointerenter', () => {
      if (leaveTimer) clearTimeout(leaveTimer);
      hovered = true;
      update();
    });
    group.addEventListener('pointerleave', () => {
      leaveTimer = setTimeout(() => { hovered = false; update(); }, 170);
    });
    group.addEventListener('focusin', event => { keyboard = event.target.matches(':focus-visible'); update(); });
    group.addEventListener('focusout', () => { keyboard = false; update(); });
    group.addEventListener('keydown', () => { keyboard = true; update(); });
    group.addEventListener('pointerdown', () => { keyboard = false; });
    slider.addEventListener('pointerdown', event => {
      if (slider.disabled || !event.isPrimary || event.button !== 0) return;
      restoreIcon();
      pointer = event.pointerId;
      group.setAttribute('data-adjusting', '');
      update();
    });
    // A drag may finish beyond the slider or even outside the entire row.
    function release(event) {
      if (pointer !== event.pointerId) return;
      pointer = null;
      restoreIcon();
      hovered = group.matches(':hover');
      update();
    }
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', reset);
    slider.addEventListener('blur', restoreIcon);
    touch?.addEventListener('change', update);
    function feedback() {
      if (pointer !== null || document.activeElement !== slider) return;
      restoreIcon();
      group.setAttribute('data-adjusting', '');
      feedbackTimer = setTimeout(restoreIcon, 700);
    }
    return { feedback, reset, update };
  }

  // Own absolute slider edits separately from polling and connection settings.
  // Queue only the latest target, bound to the route/track visible when edited.
  function create({ group, slider, label, execute, onChange, now = Date.now }) {
    const presentation = bindPresentation(group, slider);
    let player = null, editing = false, revision = 0, deadline = Infinity;
    let queued = null, sending = false, closed = false;
    function observe(next) {
      if (identity(player) !== identity(next)) { revision++; editing = false; queued = null; }
      player = next;
      if (editing && !queued && !sending && Number(slider.value) === player?.volume) editing = false;
    }
    function display(value) {
      slider.style.setProperty('--level', String(slider.value / 100));
      label.textContent = Number.isFinite(value) ? `${value}%` : '—';
    }
    function render(disabled) {
      if (slider.disabled !== disabled) {
        slider.disabled = disabled;
        if (disabled) presentation.reset();
        else presentation.update();
      }
      if (disabled || now() > deadline) { editing = false; queued = null; }
      if (!editing) {
        slider.value = String(player?.volume ?? 0);
        display(player?.volume);
      }
    }
    async function flush() {
      sending = true;
      try {
        while (queued && !closed) {
          const intent = queued; queued = null;
          if (identity(intent.player) !== identity(player)) continue;
          const result = await execute('volume_set', intent.player, { amount: intent.amount });
          if (intent.revision === revision && !queued) {
            if (!result?.ok) editing = false;
            deadline = now() + 3000;
          }
        }
      } finally { sending = false; onChange(); }
    }
    slider.addEventListener('input', () => {
      if (slider.disabled || closed) return;
      editing = true; revision++; deadline = Infinity;
      display(Number(slider.value));
      presentation.feedback();
    });
    slider.addEventListener('change', () => {
      const amount = Number(slider.value);
      if (slider.disabled || !player || closed || !Number.isInteger(amount) || amount < 0 || amount > 100) return;
      editing = true;
      queued = { player, amount, revision };
      if (!sending) void flush();
    });
    return { observe, render, close() { closed = true; queued = null; presentation.reset(); },
      get editing() { return editing; }, get sending() { return sending; } };
  }
  root.MusicDeckPopupVolume = Object.freeze({ create });
})(globalThis);

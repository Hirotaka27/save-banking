(function () {
  function formatMoney(value, currency) {
    var amount = Number(value) || 0;
    try {
      return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: currency || 'IDR',
        maximumFractionDigits: 0,
      }).format(amount);
    } catch (err) {
      return (currency || 'IDR') + ' ' + amount;
    }
  }

  document.querySelectorAll('[data-pairing-code]').forEach(function (input) {
    input.addEventListener('input', function () {
      var raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      input.value = raw.length > 5 ? raw.slice(0, 5) + '-' + raw.slice(5) : raw;
    });
  });

  function formatAmountInput(input) {
    var digits = input.value.replace(/\D/g, '').slice(0, 15);
    input.value = digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
  }

  document.querySelectorAll('[data-amount-input]').forEach(function (input) {
    input.addEventListener('input', function () {
      formatAmountInput(input);
    });
  });

  document.querySelectorAll('[data-amount-chip]').forEach(function (button) {
    button.addEventListener('click', function () {
      var input = document.querySelector('[data-amount-input]');
      if (!input) return;
      input.value = String(button.getAttribute('data-amount-chip') || '').replace(/\D/g, '');
      formatAmountInput(input);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  });

  var app = document.querySelector('[data-user-app]');
  if (app) {
    var csrf = app.getAttribute('data-csrf') || '';
    var setText = function (selector, text) {
      var el = app.querySelector(selector);
      if (el) el.textContent = text;
    };

    var applyState = function (state) {
      if (!state || typeof state.today_total !== 'number') return;
      var pct = Math.max(0, Math.min(100, Number(state.percentage) || 0));
      setText('[data-state="remaining"]', formatMoney(state.remaining, state.currency));
      setText('[data-state="today-total"]', formatMoney(state.today_total, state.currency));
      setText('[data-state="limit"]', formatMoney(state.daily_limit, state.currency));
      setText('[data-state="pct"]', pct + '% terpakai');
      setText('[data-state="hero-label"]', state.locked ? 'Limit hari ini tercapai' : 'Sisa limit hari ini');

      var badge = app.querySelector('[data-state="locked-badge"]');
      if (badge) {
        badge.textContent = state.locked ? 'Limit tercapai' : 'Aman';
        badge.classList.toggle('danger', Boolean(state.locked));
        badge.classList.toggle('ok', !state.locked);
      }

      var bar = app.querySelector('[data-state="progress-bar"]');
      if (bar) bar.style.width = pct + '%';

      var progress = app.querySelector('[data-state="progress"]');
      if (progress) {
        progress.classList.toggle('danger', pct >= 100);
        progress.classList.toggle('warn', pct >= 75 && pct < 100);
        progress.setAttribute('aria-valuenow', String(pct));
      }

      var alert = app.querySelector('[data-state="locked-alert"]');
      if (alert) alert.hidden = !state.locked;
    };

    var handleUnauthorized = function (res) {
      if (res.status === 401) {
        window.location.href = '/app/pair';
        return true;
      }
      return false;
    };

    var refresh = async function (heartbeat) {
      try {
        var headers = { Accept: 'application/json' };
        if (heartbeat) {
          headers['Content-Type'] = 'application/json';
          headers['x-csrf-token'] = csrf;
        }
        var res = await fetch(heartbeat ? '/api/user/heartbeat' : '/api/user/state', {
          method: heartbeat ? 'POST' : 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: headers,
          body: heartbeat ? '{}' : undefined,
        });
        if (handleUnauthorized(res)) return;
        if (!res.ok) return;
        applyState(await res.json());
      } catch (err) {
        // Offline atau jaringan putus: biarkan data terakhir tetap tampil.
      }
    };

    refresh(false);
    window.setInterval(function () {
      if (document.visibilityState === 'visible') refresh(false);
    }, 25_000);
    window.setInterval(function () {
      if (document.visibilityState === 'visible') refresh(true);
    }, 60_000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refresh(true);
    });
  }

  if (
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1')
  ) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/app-sw.js', { scope: '/app' }).catch(function () {
        // PWA tetap bisa dipakai tanpa service worker.
      });
    });
  }

  var deferredInstall = null;
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredInstall = event;
    document.querySelectorAll('[data-install-app]').forEach(function (button) {
      button.hidden = false;
    });
  });
  window.addEventListener('appinstalled', function () {
    document.querySelectorAll('[data-install-app]').forEach(function (button) {
      button.hidden = true;
    });
  });
  document.addEventListener('click', async function (event) {
    var target = event.target && event.target.closest ? event.target.closest('[data-install-app]') : null;
    if (!target || !deferredInstall) return;
    try {
      deferredInstall.prompt();
      await deferredInstall.userChoice;
    } catch (err) {
      // abaikan
    }
    deferredInstall = null;
    target.hidden = true;
  });
})();

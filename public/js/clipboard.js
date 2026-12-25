(function () {
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback untuk Safari/iOS atau browser yang menolak Clipboard API.
    }

    try {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.setAttribute('inputmode', 'none');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '0';
      textarea.style.width = '2em';
      textarea.style.height = '2em';
      textarea.style.padding = '0';
      textarea.style.border = 'none';
      textarea.style.outline = 'none';
      textarea.style.boxShadow = 'none';
      textarea.style.background = 'transparent';
      textarea.style.opacity = '0';
      textarea.style.fontSize = '16px';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);

      try {
        textarea.focus();
        textarea.select();
        if (typeof textarea.setSelectionRange === 'function') {
          textarea.setSelectionRange(0, text.length);
        }
      } catch {
        // Sebagian browser lama menolak fokus/selection pada elemen readonly.
      }

      var selected = false;
      if (typeof document.createRange === 'function' && typeof window.getSelection === 'function') {
        try {
          var range = document.createRange();
          range.selectNodeContents(textarea);
          var selection = window.getSelection();
          if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
            selected = true;
          }
        } catch {
          selected = false;
        }
      }

      var ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }

      if (selected) {
        try {
          var clearSelection = window.getSelection();
          if (clearSelection) clearSelection.removeAllRanges();
        } catch {
          // abaikan
        }
      }
      try {
        textarea.remove();
      } catch {
        // abaikan
      }
      return ok;
    } catch {
      return false;
    }
  }

  document.querySelectorAll('[data-copy-target]').forEach(function (button) {
    var resetTimer;
    var label = (button.textContent || '').trim() || 'Salin';

    button.addEventListener('click', async function () {
      var targetId = button.dataset.copyTarget || '';
      var target = document.getElementById(targetId);
      var feedback =
        document.querySelector('[data-copy-feedback="' + targetId + '"]') ||
        document.querySelector('[data-copy-feedback="global"]');
      var text = target && target.textContent ? target.textContent.trim() : '';

      if (!text || text === '-') {
        if (feedback) feedback.textContent = 'Tidak ada teks untuk disalin.';
        return;
      }

      var copied = await copyText(text);
      button.textContent = copied ? 'Tersalin' : 'Gagal';
      button.classList.toggle('copied', copied);
      if (feedback) {
        feedback.textContent = copied
          ? 'Berhasil disalin ke clipboard.'
          : 'Gagal menyalin. Salin teks secara manual.';
      }

      if (resetTimer) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(function () {
        button.textContent = label;
        button.classList.remove('copied');
        if (feedback) feedback.textContent = '';
      }, 1800);
    });
  });
})();

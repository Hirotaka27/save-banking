(function () {
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback untuk browser/konteks yang menolak Clipboard API.
    }

    try {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      var ok = document.execCommand('copy');
      textarea.remove();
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

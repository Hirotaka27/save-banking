(function () {
  var shell = document.getElementById('app-shell');
  var toggle = document.getElementById('menu-toggle');
  var sidebar = document.getElementById('app-sidebar');
  if (!shell || !toggle || !sidebar) return;

  var backdrop = shell.querySelector('.sidebar-backdrop');
  var closeButtons = shell.querySelectorAll('[data-sidebar-close]');
  var mobileQuery = window.matchMedia('(max-width: 860px)');
  var desktopKey = 'sb_sidebar_collapsed';

  function isMobile() {
    return mobileQuery.matches;
  }

  function sync() {
    var mobile = isMobile();
    var open = mobile
      ? shell.classList.contains('nav-open')
      : !shell.classList.contains('sidebar-collapsed');

    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute(
      'aria-label',
      mobile
        ? open ? 'Tutup menu navigasi' : 'Buka menu navigasi'
        : open ? 'Ciutkan sidebar' : 'Buka sidebar',
    );

    var hidden = mobile && !open;
    sidebar.setAttribute('aria-hidden', String(hidden));
    if (hidden) sidebar.setAttribute('inert', '');
    else sidebar.removeAttribute('inert');
  }

  function setMobile(open) {
    shell.classList.toggle('nav-open', open);
    document.body.classList.toggle('nav-lock', open && isMobile());
    sync();
    if (open && isMobile()) {
      var first = sidebar.querySelector('.sidebar-close, a, button');
      if (first) first.focus({ preventScroll: true });
    }
  }

  function setDesktopCollapsed(collapsed) {
    shell.classList.toggle('sidebar-collapsed', collapsed);
    try {
      window.localStorage.setItem(desktopKey, collapsed ? '1' : '0');
    } catch {
      // localStorage bisa diblokir di mode privat.
    }
    sync();
  }

  try {
    if (!isMobile() && window.localStorage.getItem(desktopKey) === '1') {
      shell.classList.add('sidebar-collapsed');
    }
  } catch {
    // abaikan
  }

  toggle.addEventListener('click', function () {
    if (isMobile()) setMobile(!shell.classList.contains('nav-open'));
    else setDesktopCollapsed(!shell.classList.contains('sidebar-collapsed'));
  });

  closeButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (isMobile()) setMobile(false);
      else setDesktopCollapsed(true);
    });
  });

  if (backdrop) {
    backdrop.addEventListener('click', function () {
      setMobile(false);
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && shell.classList.contains('nav-open')) {
      setMobile(false);
      toggle.focus();
    }
  });

  sidebar.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      if (isMobile()) setMobile(false);
    });
  });

  function onBreakpointChange() {
    shell.classList.remove('nav-open');
    document.body.classList.remove('nav-lock');
    if (!isMobile()) {
      try {
        shell.classList.toggle('sidebar-collapsed', window.localStorage.getItem(desktopKey) === '1');
      } catch {
        // abaikan
      }
    }
    sync();
  }

  if (mobileQuery.addEventListener) mobileQuery.addEventListener('change', onBreakpointChange);
  else if (mobileQuery.addListener) mobileQuery.addListener(onBreakpointChange);

  sync();
})();

(() => {
  const manifest = document.querySelector('link[rel="manifest"]');
  if (!manifest) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '/manifest.webmanifest';
    document.head.appendChild(link);
  }

  const theme = document.querySelector('meta[name="theme-color"]');
  if (!theme) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#050816';
    document.head.appendChild(meta);
  }

  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport && !viewport.content.includes('viewport-fit')) {
    viewport.content = 'width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover';
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  let deferredPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;

    if (sessionStorage.getItem('projecthub-install-dismissed')) return;
    const banner = document.createElement('div');
    banner.className = 'app-install-banner';
    banner.innerHTML = `
      <div><strong>Install ProjectHub</strong><span>Use it like a mobile or desktop app</span></div>
      <div class="app-install-actions">
        <button type="button" class="app-install-close">Later</button>
        <button type="button" class="app-install-now">Install</button>
      </div>`;
    document.body.appendChild(banner);
    requestAnimationFrame(() => banner.classList.add('show'));

    banner.querySelector('.app-install-now').addEventListener('click', async () => {
      banner.remove();
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
    });
    banner.querySelector('.app-install-close').addEventListener('click', () => {
      sessionStorage.setItem('projecthub-install-dismissed', '1');
      banner.remove();
    });
  });

  const protectedPaths = ['/home.html', '/messenger.html', '/view-profile.html', '/edit-profile.html'];
  const isProtected = protectedPaths.some(path => location.pathname.endsWith(path));
  if (isProtected) {
    const hasToken = localStorage.getItem('ProjectHub_token');
    if (!hasToken) location.replace('/auth/login.html');
  }

  if (location.pathname.includes('/auth/login.html')) {
    return;
  }

  if (document.querySelector('.navbar') && window.innerWidth <= 768) {
    const current = location.pathname;
    const nav = document.createElement('nav');
    nav.className = 'mobile-app-nav';
    nav.setAttribute('aria-label', 'Mobile navigation');
    nav.innerHTML = `
      <a class="${current === '/' || current.endsWith('/index.html') || current.endsWith('/home.html') ? 'active' : ''}" href="/home.html"><span>⌂</span><span>Home</span></a>
      <a class="${current.endsWith('/messenger.html') ? 'active' : ''}" href="/messenger.html"><span>✉</span><span>Chats</span></a>
      <a class="${current.endsWith('/create-profile.html') ? 'active' : ''}" href="/create-profile.html"><span>＋</span><span>Create</span></a>
      <a class="${current.endsWith('/view-profile.html') ? 'active' : ''}" href="/view-profile.html"><span>●</span><span>Profile</span></a>`;
    document.body.appendChild(nav);
  }
})();

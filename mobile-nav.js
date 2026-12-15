/* Responsive navigation. No account reads or background requests. */
(() => {
  const header = document.querySelector('.top');
  const nav = header?.querySelector('.nav');
  if (!header || !nav || header.querySelector('.mobile-nav-panel')) return;
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const home = page === 'index.html' ? '' : 'index.html';
  const menuMedia = matchMedia('(max-width: 1100px)');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'btn btn-dark mobile-menu mobile-menu-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'mobile-site-nav');
  toggle.setAttribute('aria-label', 'Open navigation');
  toggle.textContent = 'Menu';
  const previous = nav.querySelector('.mobile-menu');
  if (previous) previous.replaceWith(toggle); else nav.append(toggle);
  const panel = document.createElement('div');
  panel.className = 'mobile-nav-panel';
  panel.id = 'mobile-site-nav';
  panel.hidden = true;
  panel.innerHTML = `<div class="mobile-nav-heading">Find your next step</div>
    <nav class="mobile-nav-links" aria-label="Mobile navigation">
      <a href="index.html">Home</a><a href="${home}#programs">Programs</a>
      <a href="${home}#schedule">Schedule</a><a href="${home}#pricing">Pricing</a>
      <a href="${home}#coaches">Coaches</a><a href="story.html">Our Story</a>
      <a href="${home}#location">Location</a><a href="waiver.html">Waiver</a>
      <a href="members.html">Members</a><a href="family.html">My Family / Add My Child</a><a href="index.html#contact">Contact Jeff</a><a data-gym-updates href="#">Updates</a><a class="mobile-nav-primary" href="members.html?setup=1">Set Up Member Account</a>
      <a href="waiver.html?trial=1">Trial Class Waiver</a>
    </nav><p class="mobile-nav-note">Lone Grove, Oklahoma · All levels welcome</p>`;
  const signout = document.createElement('button');
  signout.type = 'button';
  signout.className = 'btn btn-dark';
  signout.textContent = 'Sign Out';
  signout.hidden = true;
  signout.style.cssText = 'width:100%;margin-top:12px';
  const signoutStatus = document.createElement('p');
  signoutStatus.className = 'mobile-nav-note';
  signoutStatus.setAttribute('role', 'status');
  panel.append(signout, signoutStatus);
  header.append(panel);
  import('./firebase-client.js?v=54-member-nav').then(api => {
    if (!api.auth || !api.firebaseConfigured) return;
    api.onAuthStateChanged(api.auth, user => {
      signout.hidden = !user || user.isAnonymous === true;
      signoutStatus.textContent = '';
    });
    signout.addEventListener('click', async () => {
      if (signout.disabled) return;
      signout.disabled = true;
      signoutStatus.textContent = 'Signing out…';
      try {
        await api.signOut(api.auth);
        location.assign('index.html');
      } catch (error) {
        window.RRDiagnostics?.report(error,'sign-out',0,{file:'mobile-nav.js'});
        signoutStatus.textContent = 'Could not sign out. Please try again.';
        signout.disabled = false;
      }
    });
  }).catch(error => window.RRDiagnostics?.report(error,'navigation-load',0,{file:'mobile-nav.js'}));
  const backdrop = document.createElement('div');
  backdrop.className = 'nav-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('aria-hidden', 'true');
  header.after(backdrop);
  let inertElements = [];
  let priorOverflow = '';
  let priorRootOverflow = '';
  const close = (restoreFocus = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    backdrop.hidden = true;
    panel.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open navigation');
    toggle.textContent = 'Menu';
    document.body.classList.remove('navigation-open');
    document.body.style.overflow = priorOverflow;
    document.documentElement.style.overflow = priorRootOverflow;
    inertElements.forEach(([el, original]) => { el.inert = original; });
    inertElements = [];
    if (restoreFocus) toggle.focus({ preventScroll: true });
  };
  toggle.addEventListener('click', () => {
    if (!panel.hidden) return close(true);
    priorOverflow = document.body.style.overflow;
    priorRootOverflow = document.documentElement.style.overflow;
    inertElements = [...document.querySelectorAll('main, footer, .mobile-action-bar, .scroll-rail, .skip-link')]
      .filter(el => !header.contains(el)).map(el => [el, el.inert]);
    inertElements.forEach(([el]) => { el.inert = true; });
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.classList.add('navigation-open');
    panel.hidden = false;
    backdrop.hidden = false;
    panel.classList.add('is-open');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Close navigation');
    toggle.textContent = 'Close';
    panel.querySelector('a').focus({ preventScroll: true });
  });
  panel.addEventListener('click', event => { if (event.target.closest('a')) close(); });
  backdrop.addEventListener('click', () => close(true));
  document.addEventListener('keydown', event => {
    if (panel.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    if (event.key === 'Tab') {
      const focusable = [toggle, ...panel.querySelectorAll('a, button')].filter(el => !el.hidden && !el.disabled);
      const index = focusable.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); focusable.at(-1).focus(); }
      else if (!event.shiftKey && (index === focusable.length - 1 || index === -1)) { event.preventDefault(); toggle.focus(); }
    }
  });
  menuMedia.addEventListener('change', () => { if (!menuMedia.matches) close(); });
  addEventListener('pagehide', () => close());
  addEventListener('pageshow', () => close());
  if (page === 'index.html' || page === 'story.html' || page.startsWith('jiu-jitsu-')) {
    const actionBar = document.createElement('nav');
    actionBar.className = 'mobile-action-bar';
    actionBar.setAttribute('aria-label', 'Quick actions');
    actionBar.innerHTML = `<a class="mobile-action-link" href="${home}#schedule">Schedule</a>
      <a class="mobile-action-link mobile-action-primary" href="members.html">Members</a>
      <button class="mobile-action-link" type="button" data-gym-updates>Updates</button>`;
    document.body.append(actionBar);
    document.body.classList.add('has-mobile-action-bar');
    import('./member-button.js?v=57').then(module => {
      document.querySelectorAll('[data-member-action="setup"]').forEach(button => module.bindMemberButton(button, {
        signedOutLabel: 'Set Up Member Account', signedOutHref: 'members.html?setup=1'
      }));
      document.querySelectorAll('[data-member-signin]').forEach(button => module.bindMemberButton(button, {
        signedOutLabel: 'Members', signedOutHref: 'members.html', hideWhenSignedIn: true
      }));
    }).catch(() => {});
  }
  import('./weekly-updates.js?v=20261215').catch(error => {
    window.RRDiagnostics?.report(error,'updates-load',0,{file:'weekly-updates.js'});
    document.querySelectorAll('[data-gym-updates]').forEach(button => button.addEventListener('click', event => {
      event.preventDefault(); alert('Updates could not load. Please refresh and try again.');
    }));
  });

  const updateCurrent = () => {
    document.querySelectorAll('.mobile-nav-links a, .mobile-action-link[href]').forEach(link => {
      const target = new URL(link.href, location.href);
      const current = target.pathname === location.pathname && target.hash === location.hash && target.search === location.search;
      link.classList.toggle('is-active', current);
      if (current) link.setAttribute('aria-current', target.hash ? 'location' : 'page');
      else link.removeAttribute('aria-current');
    });
  };
  addEventListener('hashchange', updateCurrent);
  updateCurrent();
})();

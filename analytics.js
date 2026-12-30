/* Optional analytics cookies on public marketing pages only. No account or waiver tracking. */
(() => {
  const publicPages = new Set(["/adult-jiu-jitsu.html","/kids-jiu-jitsu.html","/judo.html","/","/index.html","/jiu-jitsu-ardmore-ok.html","/jiu-jitsu-davis-ok.html","/jiu-jitsu-dickson-ok.html","/jiu-jitsu-healdton-ok.html","/jiu-jitsu-lone-grove-ok.html","/jiu-jitsu-madill-ok.html","/jiu-jitsu-marietta-ok.html","/jiu-jitsu-pauls-valley-ok.html","/jiu-jitsu-ringling-ok.html","/jiu-jitsu-sulphur-ok.html","/jiu-jitsu-thackerville-ok.html","/jiu-jitsu-wilson-ok.html","/jiu-jitsu-wynnewood-ok.html","/story.html"]);
  const privacyPage = location.pathname === '/privacy.html';
  if ((!publicPages.has(location.pathname) && !privacyPage) || window.redRoadConsentReady) return;
  window.redRoadConsentReady = true;

  const production = ['redroadbjj.com', 'www.redroadbjj.com'].includes(location.hostname);
  const key='rr-analytics-consent-v2';
  let choice=null;
  try {
    const saved=localStorage.getItem(key);
    if(saved==='accepted'||saved==='declined') choice=saved;
    else if(JSON.parse(localStorage.getItem('rr-analytics-consent-v1'))?.choice==='declined') choice='declined';
  } catch {}
  const blocked=navigator.globalPrivacyControl===true || navigator.doNotTrack==='1' || window.doNotTrack==='1' || navigator.webdriver===true || !production;
  const excluded=()=>blocked || privacyPage || choice==='declined';
  const consent=state=>({analytics_storage:state,ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
  let started=false;
  function cleanCookies() {
    document.cookie.split(';').forEach(part => {
      const name = part.split('=')[0].trim();
      if (!/^(_ga($|_)|_gid$|_gat($|_)|_clck$|_clsk$)/.test(name)) return;
      ['', location.hostname, '.' + location.hostname, 'redroadbjj.com', '.redroadbjj.com'].forEach(domain => {
        document.cookie = name + '=; Max-Age=0; path=/; SameSite=Lax' + (domain ? '; domain=' + domain : '');
      });
    });
  }
  function start() {
    if (excluded() || started) return;
    started=true;
    window['ga-disable-G-64ZS7MSHJ0'] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('consent','default',consent(choice==='accepted'?'granted':'denied'));
    window.gtag('js', new Date());
    // Only retain the known Google Business Profile campaign. Never send arbitrary query data.
    const page = new URL(location.origin + location.pathname);
    const tags = new URLSearchParams(location.search);
    if (tags.get('utm_source') === 'google' && tags.get('utm_medium') === 'organic' && tags.get('utm_campaign') === 'gbp') {
      page.search = 'utm_source=google&utm_medium=organic&utm_campaign=gbp';
    }
    window.gtag('config', 'G-64ZS7MSHJ0', {page_location:page.href, allow_google_signals:false, allow_ad_personalization_signals:false});
    const google = document.createElement('script');
    google.async = true;
    google.src = 'https://www.googletagmanager.com/gtag/js?id=G-64ZS7MSHJ0';
    document.head.appendChild(google);
    window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    window.clarity('consentv2',{analytics_Storage:choice==='accepted'?'granted':'denied',ad_Storage:'denied'});
    const clarity = document.createElement('script');
    clarity.async = true;
    clarity.src = 'https://www.clarity.ms/tag/yjd9pzgdos';
    document.head.appendChild(clarity);
  }
  document.addEventListener('click', event => {
    if (excluded() || !started) return;
    const textButton = event.target.closest?.('[data-text-jeff],a[href^="sms:"]');
    if (textButton) {
      const eventName = textButton.matches('[data-text-jeff]') ? 'contact_jeff_click' : 'click_text';
      try { window.gtag('event',eventName); window.clarity('event',eventName); } catch {}
      return;
    }
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return;
    if (link.closest('.rr-week')) {
      const program = {'/adult-jiu-jitsu.html':'adult','/kids-jiu-jitsu.html':'kids','/judo.html':'judo'}[url.pathname];
      if (program) {
        const eventName = 'schedule_' + program + '_click';
        try { window.gtag('event',eventName); window.clarity('event',eventName); } catch {}
      }
      return;
    }
    const name = url.pathname === '/family.html' ? 'family_enrollment_click' : url.pathname === '/waiver.html' && url.searchParams.get('trial') === '1' ? 'trial_click' : url.pathname === '/enroll.html' ? 'enroll_click' : null;
    if (name) { try { window.gtag('event',name); window.clarity('event',name); } catch {} }
  });
  // Retain cookies only after an affirmative choice; never collect on private pages.
  if (choice!=='accepted' || blocked) { try { cleanCookies(); } catch {} }
  start();
  window.RedRoadAnalytics=Object.freeze({version:'20261230',status(){return {production,privacyPage,blocked,excluded:excluded(),consent:choice==='accepted'?'granted':'denied',started,measurementId:'G-64ZS7MSHJ0'};}});
  if (blocked) return;
  const panel=document.createElement('section');
  panel.id='rr-cookie-notice';
  panel.setAttribute('aria-label','Optional website analytics');
  const msg=document.createElement('p');
  msg.textContent='Google Analytics and Microsoft Clarity use limited cookieless measurement until you choose. Advertising cookies stay off.';
  const actions=document.createElement('div');actions.className='rr-cookie-actions';
  const accept=document.createElement('button');accept.type='button';accept.textContent='Allow cookies';
  const reject=document.createElement('button');reject.type='button';reject.textContent='Decline analytics';
  const policy=document.createElement('a');policy.href='/privacy.html';policy.textContent='Privacy policy';
  const status=document.createElement('p');status.setAttribute('role','status');
  actions.append(accept,reject);panel.append(msg,actions,policy,status);const hero=document.querySelector('main > .hero, main > .local-hero, main > .program-intro');
  if(hero)hero.after(panel);
  else (document.querySelector('footer')||document.body).appendChild(panel);
  panel.hidden=privacyPage || choice!==null;
  const buttons=[...document.querySelectorAll('[data-cookie-settings]')];
  if(!buttons.length){
    const footer=document.createElement('div');footer.className='rr-privacy-links';
    const btn=document.createElement('button');btn.type='button';btn.textContent='Analytics preferences';footer.appendChild(btn);document.body.appendChild(footer);buttons.push(btn);
  }
  function show(open){panel.hidden=!open;buttons.forEach(b=>b.setAttribute('aria-expanded',String(open)));}
  buttons.forEach(b=>{b.hidden=false;b.setAttribute('aria-expanded',String(!panel.hidden));b.addEventListener('click',()=>{show(panel.hidden);if(!panel.hidden){panel.scrollIntoView({block:"center"});accept.focus({preventScroll:true});}});});
  function select(next){
    choice=next;
    let persisted=false;
    try{localStorage.setItem(key,next);localStorage.setItem('rr-analytics-consent-v1',JSON.stringify({choice:next}));persisted=localStorage.getItem(key)===next;}catch{}
    if(next==='declined'){
      if(started){window.gtag('consent','update',consent('denied'));window.clarity('consentv2',{analytics_Storage:'denied',ad_Storage:'denied'});window['ga-disable-G-64ZS7MSHJ0']=true;}
      try{cleanCookies();}catch{}
    }
    if(persisted){location.reload();return;}
    if(next==='accepted'&&!privacyPage){
      if(!started)start();
      else{window['ga-disable-G-64ZS7MSHJ0']=false;window.gtag('consent','update',consent('granted'));window.clarity('consentv2',{analytics_Storage:'granted',ad_Storage:'denied'});}
    }
    status.textContent='Your preference applies to this page. Your browser prevented saving it.';
  }
  accept.addEventListener('click',()=>select('accepted'));
  reject.addEventListener('click',()=>select('declined'));
})();

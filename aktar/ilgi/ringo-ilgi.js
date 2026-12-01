/* Ringo İlgi Alanları — kayıt dışındaki her yer (main-app.js'e bağımsız modül).
   - Ana ekran: "✨ Sana uygun ajanslar" şeridi (#homeFeaturedAgenciesSection'ın üstüne), ilgi seçmemiş eski üyelere bir kez sorar.
   - RingoIlgi.profilDuzen(form)      → profil düzenleme formunun üstüne ilgi seçici (anında kaydeder)
   - RingoIlgi.ajansKonu(form, id)    → ajans görünüm formunun üstüne konu seçici (en çok 3; sahip/yönetici)
   - RingoIlgi.cipHtml(liste)         → profilde gösterilen çipler (ringo-profile.js)
   Sunucu: /api/ilgi (GET kendi listem, POST kaydet), /api/agencies (konular). Katalog: lib/ilgi.js ile aynı. */
(function () {
  'use strict';
  if (window.RingoIlgi) return;
  var ILGILER = [
    ['oyun', '🎮', 'Oyun'], ['muzik', '🎵', 'Müzik'], ['sohbet', '💬', 'Sohbet'], ['astroloji', '🔮', 'Astroloji'],
    ['spor', '⚽', 'Spor'], ['film', '🎬', 'Film & Dizi'], ['dertlesme', '🫂', 'Dertleşme'], ['yemek', '🍳', 'Yemek'],
    ['seyahat', '✈️', 'Seyahat'], ['teknoloji', '💻', 'Teknoloji'], ['moda', '👗', 'Moda & Güzellik'], ['kitap', '📚', 'Kitap']
  ];
  var BUL = {}; ILGILER.forEach(function (x) { BUL[x[0]] = x; });
  var benim = null; // null: bilinmiyor / giriş yok

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(url, body) {
    return fetch(url, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'İşlem yapılamadı.'); e.status = r.status; throw e; } return d; }); });
  }
  function stil() {
    if (document.getElementById('rilgi-stil')) return;
    var s = document.createElement('style'); s.id = 'rilgi-stil';
    s.textContent =
      '.rilgi{margin:0 0 14px;padding:14px;border-radius:18px;background:#fff;border:1px solid #ece6f7;box-shadow:0 10px 24px -18px rgba(138,63,252,.5);color:#1d1230;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
      '.rilgi h3{margin:0 0 4px;font-size:15px;font-weight:800}.rilgi p{margin:0 0 10px;font-size:12.5px;color:#6b5b84}' +
      '.rilgi-ciplar{display:flex;flex-wrap:wrap;gap:7px}' +
      '.rilgi-cip{display:inline-flex;align-items:center;gap:5px;min-height:36px;padding:0 12px;border-radius:999px;border:1.5px solid #e3d9f5;background:#f8f5fe;color:#3d3456;font:700 13px/1 system-ui,sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
      '.rilgi-cip[aria-pressed=true]{border-color:transparent;color:#fff;background:linear-gradient(100deg,#ff2bd6,#9b2bff 60%,#2d6bff);box-shadow:0 6px 14px -8px rgba(155,43,255,.9)}' +
      '.rilgi-durum{min-height:16px;margin-top:8px;font-size:12px;color:#9b2bff;font-weight:700}' +
      '.rilgi-goster{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 2px}.rilgi-goster span{padding:5px 10px;border-radius:999px;background:#f4eefe;color:#4a3a6a;font:700 12px/1 system-ui,sans-serif}' +
      '.rilgi-serit{margin:0 0 14px}.rilgi-serit h2{margin:0 0 8px;font:900 16px/1.2 system-ui,sans-serif;color:#1d1230}' +
      '.rilgi-kartlar{display:flex;gap:10px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:none}.rilgi-kartlar::-webkit-scrollbar{display:none}' +
      '.rilgi-kart{flex:0 0 148px;border:0;padding:0;border-radius:16px;overflow:hidden;background:#fff;box-shadow:0 8px 20px -12px rgba(138,63,252,.6);text-align:left;cursor:pointer}' +
      '.rilgi-kart i{display:block;height:84px;background:#eee center/cover no-repeat}.rilgi-kart b{display:block;padding:8px 10px 2px;font:800 13px/1.25 system-ui,sans-serif;color:#1d1230;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.rilgi-kart small{display:block;padding:0 10px 9px;font:700 11px/1.3 system-ui,sans-serif;color:#9b2bff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.rilgi-sor{position:fixed;inset:0;z-index:6000;display:flex;align-items:flex-end;justify-content:center;background:rgba(29,18,48,.45)}' +
      '.rilgi-sor .rilgi{width:min(480px,100%);margin:0;border-radius:22px 22px 0 0;padding:18px 16px calc(16px + env(safe-area-inset-bottom))}' +
      '.rilgi-btn{display:block;width:100%;min-height:48px;margin-top:12px;border:0;border-radius:999px;color:#fff;font:800 15px system-ui,sans-serif;background:linear-gradient(100deg,#ff2bd6,#9b2bff 55%,#2d6bff)}.rilgi-btn[disabled]{opacity:.5}' +
      '.rilgi-gec{display:block;margin:8px auto 0;border:0;background:none;color:#6b5b84;font:600 13px system-ui,sans-serif;text-decoration:underline}';
    document.head.appendChild(s);
  }

  // Çip seçici: el içine çizer; secili dizi yerinde güncellenir; onDegis(secili)
  function secici(el, secili, o) {
    o = o || {}; var max = o.max || 5;
    el.innerHTML = '<div class="rilgi-ciplar">' + ILGILER.map(function (x) {
      return '<button type="button" class="rilgi-cip" data-ilgi="' + x[0] + '" aria-pressed="' + (secili.indexOf(x[0]) >= 0) + '">' + x[1] + ' ' + esc(x[2]) + '</button>';
    }).join('') + '</div>';
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ilgi]'); if (!b) return;
      var k = b.getAttribute('data-ilgi'), i = secili.indexOf(k);
      if (i >= 0) secili.splice(i, 1);
      else { if (secili.length >= max) { if (o.uyar) o.uyar('En çok ' + max + ' seçebilirsin.'); return; } secili.push(k); }
      b.setAttribute('aria-pressed', String(i < 0));
      if (o.onDegis) o.onDegis(secili);
    });
  }
  function cipHtml(liste) {
    liste = (liste || []).filter(function (k) { return BUL[k]; });
    if (!liste.length) return '';
    stil();
    return '<div class="rilgi-goster">' + liste.map(function (k) { return '<span>' + BUL[k][1] + ' ' + esc(BUL[k][2]) + '</span>'; }).join('') + '</div>';
  }

  // Profil düzenleme: formun üstüne blok; değişince 600 ms sonra kaydeder
  function profilDuzen(form) {
    if (!form || form.parentNode.querySelector('.rilgi[data-profil]')) return;
    stil();
    var kutu = document.createElement('section'); kutu.className = 'rilgi'; kutu.setAttribute('data-profil', '');
    kutu.innerHTML = '<h3>İlgi alanlarım</h3><p>En çok 5 seç. Sana uygun odalar ve ajanslar buna göre öne çıkar.</p><div data-c></div><div class="rilgi-durum" data-d></div>';
    form.parentNode.insertBefore(kutu, form);
    var d = kutu.querySelector('[data-d]'), zaman = null;
    function ciz(liste) {
      var secili = (liste || []).slice();
      secici(kutu.querySelector('[data-c]'), secili, { max: 5, uyar: function (m) { d.textContent = m; }, onDegis: function () {
        d.textContent = 'Kaydediliyor…'; clearTimeout(zaman);
        zaman = setTimeout(function () {
          api('/api/ilgi', { ilgi: secili }).then(function (r) { benim = r.ilgi || secili.slice(); d.textContent = '✓ Kaydedildi'; anaSerit(true); })
            .catch(function (e) { d.textContent = e.message; });
        }, 600);
      } });
    }
    if (benim) ciz(benim); else api('/api/ilgi').then(function (r) { benim = r.ilgi || []; ciz(benim); }).catch(function () { ciz([]); });
  }

  // Ajans görünümü: konular (en çok 3)
  function ajansKonu(form, agencyId) {
    if (!form || !agencyId || form.parentNode.querySelector('.rilgi[data-ajans]')) return;
    stil();
    var kutu = document.createElement('section'); kutu.className = 'rilgi'; kutu.setAttribute('data-ajans', '');
    kutu.innerHTML = '<h3>Ajans konuları</h3><p>En çok 3 seç. Bu konularla ilgilenen üyelerin ana ekranında "Sana uygun" olarak öne çıkarsın.</p><div data-c></div><div class="rilgi-durum" data-d></div>';
    form.parentNode.insertBefore(kutu, form);
    var d = kutu.querySelector('[data-d]'), zaman = null;
    api('/api/agencies').catch(function () { return {}; }).then(function (r) {
      var a = (r.agencies || []).filter(function (x) { return String(x.id) === String(agencyId); })[0];
      var secili = ((a && a.konular) || []).slice();
      secici(kutu.querySelector('[data-c]'), secili, { max: 3, uyar: function (m) { d.textContent = m; }, onDegis: function () {
        d.textContent = 'Kaydediliyor…'; clearTimeout(zaman);
        zaman = setTimeout(function () {
          api('/api/ilgi', { action: 'ajans', agency_id: agencyId, konular: secili }).then(function () { d.textContent = '✓ Kaydedildi (ana ekranda 1 dk içinde güncellenir)'; })
            .catch(function (e) { d.textContent = e.message; });
        }, 600);
      } });
    });
  }

  // Ana ekran şeridi: ilgime uyan ajanslar (eşleşme sayısı, sonra çevrimiçi)
  var seritYapildi = false;
  function anaSerit(yenile) {
    var hedef = document.getElementById('homeFeaturedAgenciesSection');
    if (!hedef || !benim) return;
    if (seritYapildi && !yenile) return; seritYapildi = true;
    var eski = document.getElementById('rilgiSerit'); if (eski) eski.remove();
    if (!benim.length) return;
    api('/api/agencies').then(function (r) {
      var liste = (r.agencies || []).map(function (a) {
        var ort = (a.konular || []).filter(function (k) { return benim.indexOf(k) >= 0; });
        return { a: a, ort: ort };
      }).filter(function (x) { return x.ort.length; })
        .sort(function (x, y) { return (y.ort.length - x.ort.length) || ((y.a.online_count || 0) - (x.a.online_count || 0)); }).slice(0, 10);
      if (!liste.length) return;
      stil();
      var sec = document.createElement('section'); sec.id = 'rilgiSerit'; sec.className = 'section rilgi-serit';
      sec.innerHTML = '<h2>✨ Sana uygun ajanslar</h2><div class="rilgi-kartlar">' + liste.map(function (x) {
        var a = x.a, resim = a.cover_url || a.logo_url || '';
        return '<button type="button" class="rilgi-kart" data-open-agency="' + esc(a.id) + '"><i style="' + (resim ? 'background-image:url(\'' + esc(resim) + '\')' : 'background:linear-gradient(135deg,#ff2bd6,#9b2bff,#2d6bff)') + '"></i>' +
          '<b>' + esc(a.name) + '</b><small>' + x.ort.map(function (k) { return BUL[k][1] + ' ' + BUL[k][2]; }).join(' · ') + '</small></button>';
      }).join('') + '</div>';
      if (!document.getElementById('rilgiSerit')) hedef.parentNode.insertBefore(sec, hedef);
    }).catch(function () {});
  }

  // İlgi seçmemiş eski üyeye bir kez sor (3 günde bir en fazla)
  function sor() {
    try { var t = Number(localStorage.getItem('rilgi_sor') || 0); if (Date.now() - t < 3 * 864e5) return; localStorage.setItem('rilgi_sor', String(Date.now())); } catch (_) {}
    stil();
    var ort = document.createElement('div'); ort.className = 'rilgi-sor';
    ort.innerHTML = '<section class="rilgi"><h3>Neler ilgini çeker? ✨</h3><p>3–5 tane seç; sana uygun odaları ve ajansları öne çıkaralım.</p><div data-c></div>' +
      '<div class="rilgi-durum" data-d></div><button type="button" class="rilgi-btn" data-k disabled>Kaydet</button><button type="button" class="rilgi-gec" data-g>Şimdi değil</button></section>';
    document.body.appendChild(ort);
    var secili = [], btn = ort.querySelector('[data-k]'), d = ort.querySelector('[data-d]');
    secici(ort.querySelector('[data-c]'), secili, { max: 5, uyar: function (m) { d.textContent = m; }, onDegis: function () { btn.disabled = secili.length < 3; d.textContent = secili.length < 3 ? (3 - secili.length) + ' tane daha seç' : ''; } });
    ort.querySelector('[data-g]').onclick = function () { ort.remove(); };
    ort.addEventListener('click', function (e) { if (e.target === ort) ort.remove(); });
    btn.onclick = function () {
      btn.disabled = true;
      api('/api/ilgi', { ilgi: secili }).then(function (r) { benim = r.ilgi || secili; ort.remove(); anaSerit(true); })
        .catch(function (e) { d.textContent = e.message; btn.disabled = false; });
    };
  }

  function basla() {
    if (!document.getElementById('homeFeaturedAgenciesSection')) return; // yalnız ana uygulama
    api('/api/ilgi').then(function (r) {
      benim = r.ilgi || [];
      anaSerit();
      if (!benim.length) setTimeout(sor, 6000);
    }).catch(function () {});
  }

  window.RingoIlgi = { ILGILER: ILGILER, secici: secici, cipHtml: cipHtml, profilDuzen: profilDuzen, ajansKonu: ajansKonu, anaSerit: anaSerit };
  if (document.readyState === 'complete') setTimeout(basla, 1500); else window.addEventListener('load', function () { setTimeout(basla, 1500); });
})();

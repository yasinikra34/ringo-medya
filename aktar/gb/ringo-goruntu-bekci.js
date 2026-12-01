/* Ringo Görüntü Bekçisi — telefonun içinde çalışan uygunsuz görüntü (çıplaklık/cinsel içerik) taraması.
   Görüntü hiçbir yere gönderilmez (KVKK + maliyet sıfır): video karesi 224×224'e küçültülür, TensorFlow.js ile
   NSFW modeli (nsfwjs mobilenet_v2, MIT, /assets/goruntu-model/) telefonda çalışır; sunucuya yalnız skor gider.

   RingoGoruntuBekci.izle(video, { tur:'pk'|'dj'|'oda', id, kisi, kendi:bool, track?, notKap?, notYok?, uyari?(metin) }) → durdur()
     kendi=true  : kendi kameram. Algılanınca track.enabled=false (20 sn), uyarı, /api/goruntu-bekci taraf='kendi'.
     kendi=false : gelen yayın. Algılanınca video bulanıklaşır (temiz 2 kontrolden sonra açılır), bildirim taraf='izleyici'.
   Kural: Porn+Hentai olasılığı ≥ 0.70 art arda 2 kontrolde → ihlal. Model ilk izle() çağrısında tembel yüklenir. */
(function () {
  'use strict';
  if (window.RingoGoruntuBekci) return;
  var TF = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
  var MODEL = '/assets/goruntu-model/model.json';
  var SINIF = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'];
  var ESIK = 0.70, TEMIZ = 0.40, KAPALI_MS = 20000;
  var yukleniyor = null, model = null, kuyruk = Promise.resolve(), cv = null, yavas = 1;

  function stil() {
    if (document.getElementById('rgb-stil')) return;
    var s = document.createElement('style'); s.id = 'rgb-stil';
    s.textContent = '.rgb-gizli{filter:blur(28px) brightness(.75)!important}' +
      '.rgb-not{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:30;max-width:86%;padding:10px 14px;border-radius:14px;' +
      'background:rgba(255,255,255,.95);color:#1d1230;font:700 13px/1.35 system-ui,sans-serif;text-align:center;box-shadow:0 10px 24px rgba(0,0,0,.25);pointer-events:none}';
    document.head.appendChild(s);
  }
  function betik(src) {
    return new Promise(function (ok, no) {
      if (window.tf) return ok();
      var s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = function () { ok(); }; s.onerror = function () { no(new Error('tf')); }; document.head.appendChild(s);
    });
  }
  function yukle() {
    if (!yukleniyor) yukleniyor = betik(TF).then(function () { return window.tf.ready(); })
      .then(function () { return window.tf.loadLayersModel(MODEL); })
      .then(function (m) { model = m; return m; })
      .catch(function (e) { yukleniyor = null; throw e; });
    return yukleniyor;
  }
  // Tek kare sınıflandır → { skor: Porn+Hentai, olasılıklar } (aynı anda tek tahmin: kuyruk)
  function sinifla(video) {
    var is = kuyruk.then(function () {
      if (!model || !video || video.readyState < 2 || !video.videoWidth) return null;
      if (!cv) { cv = document.createElement('canvas'); cv.width = cv.height = 224; }
      var g = cv.getContext('2d', { willReadFrequently: true });
      try { g.drawImage(video, 0, 0, 224, 224); } catch (_) { return null; }
      var t0 = performance.now();
      var p = window.tf.tidy(function () {
        return model.predict(window.tf.browser.fromPixels(cv).toFloat().div(255).expandDims(0));
      });
      return p.data().then(function (d) {
        p.dispose();
        yavas = performance.now() - t0 > 600 ? 2 : 1; // yavaş telefonda aralık iki katı
        var o = {}; SINIF.forEach(function (k, i) { o[k] = d[i]; });
        return { skor: o.Porn + o.Hentai, o: o };
      });
    });
    kuyruk = is.catch(function () {});
    return is;
  }
  function bildir(x) {
    try {
      fetch('/api/goruntu-bekci', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x), keepalive: true })
        .catch(function () {});
    } catch (_) {}
  }
  function not(video, metin, opt) {
    if (opt && opt.notYok) return null;
    var kap = (opt && opt.notKap) || video.parentElement; if (!kap) return null;
    if (getComputedStyle(kap).position === 'static') kap.style.position = 'relative';
    var n = document.createElement('div'); n.className = 'rgb-not'; n.textContent = metin; kap.appendChild(n); return n;
  }

  function izle(video, opt) {
    opt = opt || {};
    if (!video || !opt.tur || !opt.id) return function () {};
    stil();
    var bitti = false, ust = 0, temiz = 0, gizli = false, kapali = false, sonBildirim = 0, zaman = null, notEl = null;
    var aralik = opt.kendi ? 4000 : 6000 + Math.random() * 2000; // izleyiciler dağınık zamanlarda tarar
    function sonraki() { if (!bitti) zaman = setTimeout(tur, aralik * yavas); }
    function tur() {
      if (bitti) return;
      if (document.hidden || !video.isConnected) return sonraki();
      sinifla(video).then(function (r) {
        if (bitti || !r) return;
        if (r.skor >= ESIK) { ust++; temiz = 0; } else if (r.skor < TEMIZ) { temiz++; ust = 0; } else { ust = 0; }
        if (ust >= 2) ihlal(r.skor);
        if (gizli && temiz >= 2) { gizli = false; video.classList.remove('rgb-gizli'); if (notEl) { notEl.remove(); notEl = null; } }
      }).catch(function () {}).then(sonraki);
    }
    function ihlal(skor) {
      ust = 0;
      var simdi = Date.now();
      if (opt.kendi) {
        var tr = (video.srcObject && video.srcObject.getVideoTracks && video.srcObject.getVideoTracks()[0]) || opt.track; // önizleme izi = gönderilen iz
        if (kapali) return; // kamera zaten kapalı: aynı ihlal ikinci kez bildirilmez
        kapali = true;
        var n = null;
        if (tr) {
          tr.enabled = false;
          var uy = '⚠️ Uygunsuz görüntü algılandı. Kameran 20 saniye kapatıldı. Tekrarı yayınının durdurulmasına yol açar.';
          n = not(video, uy, opt); if (opt.uyari) try { opt.uyari(uy); } catch (_) {}
        }
        setTimeout(function () { kapali = false; if (n) n.remove(); if (!bitti && tr) tr.enabled = true; }, KAPALI_MS);
        bildir({ tur: opt.tur, id: opt.id, taraf: 'kendi', skor: skor });
      } else {
        if (!gizli) { gizli = true; video.classList.add('rgb-gizli'); notEl = not(video, '🛡️ Bu görüntü uygunsuz olabileceği için gizlendi.', opt); }
        if (simdi - sonBildirim > 60000 && opt.kisi) { sonBildirim = simdi; bildir({ tur: opt.tur, id: opt.id, kisi: opt.kisi, taraf: 'izleyici', skor: skor }); }
      }
    }
    yukle().then(function () { if (!bitti) zaman = setTimeout(tur, 1500); }).catch(function () {});
    return function durdur() {
      bitti = true; clearTimeout(zaman);
      video.classList.remove('rgb-gizli'); if (notEl) { notEl.remove(); notEl = null; }
    };
  }

  window.RingoGoruntuBekci = { izle: izle, yukle: yukle };
})();

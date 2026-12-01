/* Ringo Yazılı Çeviri — sohbetlerde yabancı dildeki mesajın altına "🌐 Çevir" düğmesi koyar.
   Bağımsız modül: mesajları kendisi bulur (MutationObserver), sohbet kodlarına dokunmaz.
   Kapsanan sohbetler: oda / ajans yazılı sohbet / özel mesaj (.ringo-message), ajans sesli oda (.rvr-msg),
   canlı PK (.pkl-msg), Lounge (.rl-msg). Kendi mesajların ve sistem satırları atlanır.
   Hedef dil: sitenin dili (RINGO_I18N), yoksa Türkçe. Sunucu: /api/ceviri (önbellekli, günlük sınır).
   Sohbet yeniden çizilse de açılan çeviriler bellekte durur ve tekrar gösterilir. */
(function () {
  'use strict';
  if (window.RingoCeviri) return;
  var DILLER = ['tr', 'en', 'de', 'fr', 'es', 'it', 'pt', 'ar', 'ru', 'az'];
  var YAZI = {
    tr: ['🌐 Çevir', 'Çevriliyor…', 'Aslını göster'], en: ['🌐 Translate', 'Translating…', 'Show original'],
    de: ['🌐 Übersetzen', 'Wird übersetzt…', 'Original'], fr: ['🌐 Traduire', 'Traduction…', 'Original'],
    es: ['🌐 Traducir', 'Traduciendo…', 'Original'], it: ['🌐 Traduci', 'Traduzione…', 'Originale'],
    pt: ['🌐 Traduzir', 'Traduzindo…', 'Original'], ar: ['🌐 ترجمة', '…جارٍ الترجمة', 'الأصل'],
    ru: ['🌐 Перевести', 'Перевод…', 'Оригинал'], az: ['🌐 Tərcümə et', 'Tərcümə olunur…', 'Orijinal']
  };
  // Seçici → mesaj metninden çıkarılacak parçalar (ad, rozet vb.)
  var HEDEFLER = [
    ['.ringo-message:not(.is-own) > p', ''],
    ['.rvr-msg:not(.sys):not(.me)', '.who'],
    ['.pkl-msg:not(.sys):not(.me)', 'b'],
    ['.rl-msg:not(.sys) .rl-bubble > span', '']
  ];
  var bellek = {}; // hedef|metin → çeviri
  var acik = {};   // hedef|metin → true (kullanıcı çevirdi, yeniden çizimde de göster)

  function hedefDil() {
    var l = ''; try { l = (window.RINGO_I18N && RINGO_I18N.getLanguage && RINGO_I18N.getLanguage()) || document.documentElement.lang || ''; } catch (_) {}
    l = String(l).slice(0, 2).toLowerCase();
    return DILLER.indexOf(l) >= 0 ? l : 'tr';
  }
  function y(i) { return (YAZI[hedefDil()] || YAZI.tr)[i]; }

  // Çok kaba dil tahmini: yalnız "bu mesaj büyük ihtimalle senin dilinde değil" demek için.
  var TR_KELIME = /(^|\s)(ve|bir|bu|ne|ben|sen|biz|siz|mi|mı|mu|mü|da|de|ki|ama|çok|cok|var|yok|için|icin|gibi|nasıl|nasil|naber|selam|merhaba|evet|hayır|hayir|tamam|abi|abla|kanka|kardeşim|kardesim|iyi|güzel|guzel|olur|oldu|değil|degil|neden|niye|şimdi|simdi|hadi|hoş|hos|geldin|teşekkür|tesekkur|sağol|sagol|benim|senin|seni|beni|lan|ya|yani|bence|şu|su|o|onu|bana|sana|kim|nerede|nerden|nereli|misin|musun|mısın|var mı|yapıyorsun|yapiyorsun|gel|git)(?=\s|$|[.,!?])/i;
  var EN_KELIME = /(^|\s)(the|and|you|are|is|what|how|hello|hi|my|your|this|that|where|from|thanks|thank|please|love|good|nice|yes|no|i'm|im|it's|can|do|does|with|for|have|bro|guys)(?=\s|$|[.,!?])/i;
  function yazi(t) {
    if (/[؀-ۿ]/.test(t)) return 'ar';
    if (/[Ѐ-ӿ]/.test(t)) return 'ru';
    if (/[Ͱ-Ͽ֐-׿ऀ-ॿ぀-ヿ一-鿿가-힯]/.test(t)) return 'x';
    return '';
  }
  function yabanciMi(t, hedef) {
    t = String(t || '').trim();
    if (t.length < 4 || !/\p{L}{2,}/u.test(t)) return false;
    if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return false;
    var alfabe = yazi(t);
    if (alfabe) return alfabe !== hedef;
    var trHarf = /[ğışİĞŞ]/.test(t), tr = trHarf || TR_KELIME.test(t);
    if (hedef === 'tr') {
      if (tr) return false;
      var kelimeler = t.split(/\s+/).filter(function (w) { return /\p{L}{2,}/u.test(w); });
      return kelimeler.length >= 2 || EN_KELIME.test(t) || /[äßñéèêàâçœ¿¡ãõ]/i.test(t);
    }
    if (hedef === 'en') return tr || /[äßñéèàâœ¿¡ãõ]/i.test(t);
    return tr || (EN_KELIME.test(t) && hedef !== 'en');
  }

  function stil() {
    if (document.getElementById('rcv-stil')) return;
    var s = document.createElement('style'); s.id = 'rcv-stil';
    s.textContent =
      '.rcv-btn{display:inline-flex;align-items:center;gap:3px;margin:3px 0 0 6px;padding:2px 9px;border:1px solid rgba(155,43,255,.35);border-radius:999px;background:rgba(255,255,255,.85);color:#9b2bff;font:700 11px/1.5 system-ui,-apple-system,sans-serif;cursor:pointer;vertical-align:middle;-webkit-tap-highlight-color:transparent}' +
      '.rcv-btn[disabled]{opacity:.6}' +
      '.rcv-out{display:block;margin-top:4px;padding:6px 9px;border-radius:10px;background:linear-gradient(100deg,rgba(255,43,214,.10),rgba(45,107,255,.10));color:inherit;font-style:italic;font-size:.95em;line-height:1.4;white-space:pre-wrap}' +
      '.rcv-out small{display:block;margin-top:2px;font-style:normal;font-size:10px;opacity:.65}';
    document.head.appendChild(s);
  }

  function metinAl(el, cikar) {
    if (!cikar) return el.textContent;
    var k = el.cloneNode(true);
    Array.prototype.forEach.call(k.querySelectorAll(cikar + ',.rcv-btn,.rcv-out'), function (n) { n.remove(); });
    return k.textContent;
  }

  function goster(el, ceviri) {
    var eski = el.querySelector('.rcv-out'); if (eski) eski.remove();
    var o = document.createElement('span'); o.className = 'rcv-out';
    o.textContent = ceviri;
    var sm = document.createElement('small'); sm.textContent = '🌐 Ringo çeviri'; o.appendChild(sm);
    el.appendChild(o);
  }

  function isle(el, cikar) {
    if (el.getAttribute('data-rcv') !== null) return;
    el.setAttribute('data-rcv', '');
    var t = metinAl(el, cikar).replace(/\s+/g, ' ').trim(), hedef = hedefDil();
    if (!yabanciMi(t, hedef)) return;
    var a = hedef + '|' + t;
    stil();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'rcv-btn';
    b.textContent = y(0);
    el.appendChild(b);
    if (acik[a] && bellek[a]) { goster(el, bellek[a]); b.textContent = y(2); }
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var var_ = el.querySelector('.rcv-out');
      if (var_) { var_.remove(); delete acik[a]; b.textContent = y(0); return; }
      if (bellek[a]) { acik[a] = true; goster(el, bellek[a]); b.textContent = y(2); return; }
      b.disabled = true; b.textContent = y(1);
      fetch('/api/ceviri', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ metin: t, hedef: hedef }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.ceviri) throw new Error(d.error || 'Çevrilemedi.'); return d; }); })
        .then(function (d) { bellek[a] = d.ceviri; acik[a] = true; goster(el, d.ceviri); b.textContent = y(2); })
        .catch(function (err) { b.textContent = y(0); var o = document.createElement('span'); o.className = 'rcv-out'; o.textContent = err.message; el.appendChild(o); setTimeout(function () { o.remove(); }, 3500); })
        .then(function () { b.disabled = false; });
    }, true);
  }

  var bekliyor = false;
  function tara() {
    bekliyor = false;
    HEDEFLER.forEach(function (h) {
      var liste = document.querySelectorAll(h[0] + ':not([data-rcv])');
      for (var i = 0; i < liste.length; i++) isle(liste[i], h[1]);
    });
  }
  function planla() { if (bekliyor) return; bekliyor = true; (window.requestAnimationFrame || setTimeout)(tara); }

  function basla() {
    tara();
    try { new MutationObserver(planla).observe(document.body, { childList: true, subtree: true }); } catch (_) { setInterval(tara, 2000); }
  }
  window.RingoCeviri = { tara: tara, yabanciMi: yabanciMi };
  if (document.body) basla(); else document.addEventListener('DOMContentLoaded', basla);
})();

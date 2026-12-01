/*!
 * Ringo Lounge · DJ Sahnesi (dj-stage.js)
 * Gerçek Lounge sohbeti + tek DJ'li canlı görüntülü yayın + hediye + şikâyet + yönetim.
 * Sunucu: /api/lounge/stage (durum, sohbet, işlemler) · /api/lounge/stage-media (Cloudflare SFU)
 * Canlı kanal: lounge:main (yalnız "değişti" haberi; veri her zaman API'den okunur)
 *
 *   const dj = RingoDJStage.create(hooks)   // lounge.js çağırır
 *   dj.isOn() · dj.cardInfo() · dj.audioActive() · dj.levels(actx) · dj.unlock() · dj.send(o)
 *   dj.openPanel() · dj.openMod() · dj.openGift() · dj.openReport() · dj.fullscreen()
 *
 * Yayın kaydedilmez. Müzik modu: gürültü engelleme / yankı kesme / otomatik kazanç kapalı, Opus stereo.
 */
(function () {
  'use strict';
  if (window.RingoDJStage) return;
  const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  /* ---------- bağlantı bekçisi (yayın donmalarına karşı) ----------
     Bir RTCPeerConnection'ı izler; şu durumlarda kurtar(sebep) BİR KEZ çağrılır (çağıran yeni bağlantı kurar):
       · 'failed' → hemen · 'disconnected' 4 sn düzelmezse (Wi-Fi ↔ mobil veri geçişi, kısa kopma)
       · ağ değişti / internet geri geldi ve bağlantı 2,5 sn içinde 'connected' değil
       · donma: 'connected' göründüğü hâlde 12 sn hiç veri akmıyor (gelen: izleyici · giden: yayıncı)
     baglandi() her 'connected' olunca çağrılır (yeniden deneme beklemesi sıfırlansın). Dönen fonksiyon izlemeyi bırakır. */
  function rtcBekci(pc, o) {
    var bitti = false, kopT = null, statT = null, son = -1, sabit = 0;
    function birak() {
      bitti = true; clearTimeout(kopT); clearInterval(statT);
      window.removeEventListener('online', ag);
      try { if (navigator.connection) navigator.connection.removeEventListener('change', ag); } catch (_) {}
    }
    function kurtar(sebep) { if (bitti) return; birak(); try { o.kurtar(sebep); } catch (_) {} }
    function durum() {
      if (bitti) return;
      var s = pc.connectionState || pc.iceConnectionState;
      if (s === 'failed') kurtar('failed');
      else if (s === 'disconnected') {
        clearTimeout(kopT);
        kopT = setTimeout(function () { var t = pc.connectionState || pc.iceConnectionState; if (t === 'disconnected' || t === 'failed') kurtar('kopma'); }, 4000);
      } else if (s === 'connected') { clearTimeout(kopT); try { if (o.baglandi) o.baglandi(); } catch (_) {} }
      else if (s === 'closed') birak();
    }
    function ag() { setTimeout(function () { if (!bitti && pc.connectionState !== 'connected') kurtar('ag'); }, 2500); }
    pc.addEventListener('connectionstatechange', durum);
    pc.addEventListener('iceconnectionstatechange', durum);
    window.addEventListener('online', ag);
    try { if (navigator.connection) navigator.connection.addEventListener('change', ag); } catch (_) {}
    statT = setInterval(function () {
      if (bitti) return;
      if (document.hidden || pc.connectionState !== 'connected') { sabit = 0; son = -1; return; }
      pc.getStats().then(function (rep) {
        if (bitti) return;
        var b = 0, tur = o.gelen ? 'inbound-rtp' : 'outbound-rtp';
        rep.forEach(function (r) { if (r.type === tur) b += Number(o.gelen ? r.bytesReceived : r.bytesSent) || 0; });
        if (b === son) { sabit += 4; if (sabit >= 12) kurtar('donma'); } else { sabit = 0; son = b; }
      }).catch(function () {});
    }, 4000);
    return birak;
  }
  // Yeniden deneme beklemesi: 1,5 → 3 → 6 → 12 → 20 sn (bağlanınca sıfırlanır)
  function beklemeSayaci() { var n = 0; return { sonraki: function () { return Math.min(20000, 1500 * Math.pow(2, n++)); }, sifirla: function () { n = 0; } }; }
  const AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 } };
  const VIDEO = facing => ({ width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 }, facingMode: facing });
  const AUDIO_BPS = 160000, VIDEO_BPS = 700000;

  function create(h) {
    const tx = (k, vars) => { let s = h.tx(k); if (vars) Object.keys(vars).forEach(n => { s = s.split('{' + n + '}').join(vars[n]); }); return s; };
    const esc = h.esc;
    const root = h.root;
    let st = null, lastId = 0, first = true, loading = false, again = false, ready = false, stopped = false;
    let pollT = 0, live = null, eventsOn = false, unlocked = false;
    const seen = new Set();
    const people = {};

    /* ---------- görüntü kaynağı (karta ve tam ekrana çizilir) ---------- */
    const video = document.createElement('video');
    video.className = 'rl-dj-src'; video.playsInline = true; video.autoplay = true; video.muted = true;
    video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', '');
    root.appendChild(video);

    /* ---------- sunucu ---------- */
    async function api(method, body, query) {
      const url = '/api/lounge/stage' + (query ? '?' + new URLSearchParams(query) : '');
      const r = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      let d = {}; try { d = await r.json(); } catch (_) {}
      if (!r.ok) { const e = new Error(d.error || tx('dj.failed')); e.status = r.status; e.code = d.code; throw e; }
      return d;
    }
    async function media(body) {
      const r = await fetch('/api/lounge/stage-media', { method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      let d = {}; try { d = await r.json(); } catch (_) {}
      if (!r.ok) { const e = new Error(d.error || tx('dj.failed')); e.status = r.status; throw e; }
      return d;
    }

    /* ---------- durum + sohbet ---------- */
    function msgText(m) {
      const meta = m.meta || {};
      if (m.kind === 'sys') {
        const key = { dj_live: 'dj.sysLive', dj_ended: 'dj.sysEnded', dj_stopped: 'dj.sysStopped' }[meta.code];
        return key ? tx(key, { name: meta.name || 'DJ' }) : '';
      }
      if (m.kind === 'gift') {
        const g = window.RingoHediye && window.RingoHediye.hediye ? window.RingoHediye.hediye(meta.gift_code) : null;
        return tx('dj.giftLine', { name: m.name, gift: (g && g.ad ? g.ad : meta.gift_name || meta.gift_code) + (meta.quantity > 1 ? ' ×' + meta.quantity : '') });
      }
      return m.body;
    }
    function render(m, initial) {
      if (m.kind === 'react') { if (!initial && m.user_id !== (st && st.me.user_id)) h.floatReact(m.body); return; }
      const text = msgText(m);
      if (!text) return;
      if (m.kind === 'sys' || m.kind === 'gift') h.addMsg({ id: m.id, kind: 'sys', gift: m.kind === 'gift', text });
      else h.addMsg({ id: m.id, kind: m.kind, name: m.name, avatar: m.avatar_url, text, dj: m.dj, user_id: m.user_id, balon: m.balon || null });
      if (m.kind === 'gift' && !initial && !seen.has(m.meta.event_id)) { seen.add(m.meta.event_id); playGift(m); }
    }
    async function refresh() {
      if (stopped) return;
      if (loading) { again = true; return; }
      loading = true;
      try {
        const wantRt = !rtOpen() && !rtConnecting && !rtOff;
        const q = lastId ? { after: lastId } : {};
        if (wantRt) q.rt = '1';
        const d = await api('GET', null, Object.keys(q).length ? q : null);
        if (wantRt) { if (d.rt && d.rt.url) rtConnect(d.rt); else rtOff = true; }
        const prev = st;
        st = d; ready = true;
        if (first) { h.clearMsgs(); }
        (d.messages || []).forEach(m => { people[m.user_id] = { name: m.name, avatar: m.avatar_url }; render(m, first); });
        if (first) (d.messages || []).forEach(m => m.meta && m.meta.event_id && seen.add(m.meta.event_id));
        lastId = Math.max(lastId, (d.messages || []).reduce((a, m) => Math.max(a, m.id), 0), first ? Number(d.last_id || 0) : 0);
        first = false;
        h.setListeners(d.viewers);
        syncMedia(prev);
        h.onChange(api_());
        if (modal === 'panel' && panelSig() !== panelLast) openPanel(); else if (modal === 'mod' && modSig() !== modLast) openMod();
      } catch (e) {
        if (e.status === 401) stopped = true;
      } finally {
        loading = false;
        if (again) { again = false; setTimeout(refresh, 50); }
      }
    }
    function schedule() {
      clearTimeout(pollT);
      const dj = st && st.me && st.me.is_live_dj, mod = st && st.me && st.me.is_mod;
      // Cloudflare odası bağlıyken: sahne, sohbet ve izleyici sayısı oradan gelir → dinleyici yoklamaz.
      // Yayındaki DJ 4 sn'de bir sorar (sahnedeki canlılığı sunucuda bu tutar); yönetici bekleyen sayılar için 30 sn.
      if (rtOpen() && !dj) {
        pollT = setTimeout(() => { (mod ? refresh() : Promise.resolve()).finally(schedule); }, 30000);
        return;
      }
      const ms = dj ? 4000 : eventsOn ? 10000 : 4000;
      pollT = setTimeout(() => { refresh().finally(schedule); }, document.hidden ? Math.max(ms, 15000) : ms);
    }

    /* ---------- Cloudflare Lounge odası ("lounge:main-stage") ---------- */
    let rt = null, rtConnecting = false, rtOff = false, rtTries = 0, rtPing = 0, rtWas = false;
    function rtOpen() { return !!(rt && rt.readyState === 1); }
    window.RingoLoungeRt = rtOpen; // lounge.js (müzik) da buna bakar
    function rtConnect(t) {
      if (stopped || rtOpen() || rtConnecting) return;
      rtConnecting = true;
      let w; try { w = new WebSocket(t.url); } catch (_) { rtConnecting = false; return rtRetry(); }
      rt = w;
      w.onopen = () => {
        rtConnecting = false; rtTries = 0;
        if (rtWas) refresh(); rtWas = true; // yeniden bağlandı: arada kaçanlar
        clearInterval(rtPing); rtPing = setInterval(() => { try { if (rt === w && w.readyState === 1) w.send('{"t":"ping"}'); } catch (_) {} }, 30000);
        schedule();
      };
      w.onmessage = e => {
        if (rt !== w || stopped) return;
        let m; try { m = JSON.parse(e.data); } catch (_) { return; }
        if (m.t === 'hello' || m.t === 'viewers') { const n = m.t === 'hello' ? m.viewers : m.n; if (Number.isFinite(n)) h.setListeners(Math.max(1, n)); }
        else if (m.t === 'stage' && st) rtStage(m);
        else if (m.t === 'music' && m.snap) { try { window.dispatchEvent(new CustomEvent('ringo:lounge-music', { detail: m.snap })); } catch (_) {} }
        else if (m.t === 'music-due') { try { window.dispatchEvent(new Event('ringo:lounge-music-due')); } catch (_) {} }
      };
      w.onclose = () => { if (rt !== w) return; rt = null; rtConnecting = false; clearInterval(rtPing); if (!stopped) { rtRetry(); schedule(); } };
      w.onerror = () => {};
    }
    function rtRetry() {
      const wait = [2000, 5000, 15000, 30000][Math.min(rtTries, 3)] + Math.random() * 2000; rtTries++;
      setTimeout(() => { if (!stopped && !rtOpen()) refresh(); }, wait);
    }
    // Cloudflare'den gelen sahne + yeni sohbet satırları: refresh() içindeki çizimin aynısı
    function rtStage(m) {
      const prev = st;
      st = Object.assign({}, st, { stage: m.stage || { on: false } });
      st.me = Object.assign({}, st.me, { is_live_dj: !!(st.stage.on && st.stage.dj_user_id === st.me.user_id) });
      if (m.hide) h.removeMsg(m.hide);
      (m.msgs || []).filter(x => Number(x.id) > lastId).forEach(x => { people[x.user_id] = { name: x.name, avatar: x.avatar_url }; render(x, false); lastId = Math.max(lastId, Number(x.id)); });
      syncMedia(prev);
      h.onChange(api_());
      if (modal === 'panel' && panelSig() !== panelLast) openPanel();
      if (!!(prev && prev.me && prev.me.is_live_dj) !== st.me.is_live_dj) schedule(); // DJ oldum/indim: yoklama aralığı değişir
    }
    function connectEvents() {
      try {
        if (!window.hatchable || !window.hatchable.events) return;
        live = window.hatchable.events.connect({ authUrl: '/api/lounge/events-token' });
        const ch = live.channel('lounge:main');
        ch.on('stage', ev => {
          eventsOn = true;
          const data = ev && ev.data;
          if (data && data.kind === 'hide' && data.id) h.removeMsg(data.id);
          if (data && data.rt && rtOpen()) return; // Cloudflare odası zaten iletti
          refresh();
        });
        ch.on('$reset', () => refresh());
        eventsOn = true;
      } catch (_) { eventsOn = false; }
    }

    // Görüntü Bekçisi (telefonda uygunsuz görüntü taraması; /assets/ringo-goruntu-bekci.js tembel yüklenir)
    function gbIzle(v, o) {
      var bitti = false, dur = null;
      function bas() { if (!bitti && window.RingoGoruntuBekci) dur = window.RingoGoruntuBekci.izle(v, o); }
      if (window.RingoGoruntuBekci) bas();
      else {
        var sc = document.querySelector('script[data-gbekci]');
        if (!sc) { sc = document.createElement('script'); sc.src = '/assets/ringo-goruntu-bekci.js?v=1'; sc.setAttribute('data-gbekci', ''); document.head.appendChild(sc); }
        sc.addEventListener('load', bas);
      }
      return function () { bitti = true; if (dur) dur(); };
    }

    /* ---------- izleme (izleyici) ---------- */
    const sub = { pc: null, session: null, key: '', stream: null, mids: {}, bekci: null };
    const subBek = beklemeSayaci(), pubBek = beklemeSayaci();
    function stopSub() {
      try { if (sub.bekci) sub.bekci(); } catch (_) {}
      try { if (sub.gb) sub.gb(); } catch (_) {}
      try { if (sub.pc) sub.pc.close(); } catch (_) {}
      Object.assign(sub, { pc: null, session: null, key: '', stream: null, mids: {}, bekci: null, gb: null, vMid: null, vName: null, kalite: '' });
      if (!pub.pc) { video.srcObject = null; levelSrc = null; }
    }
    async function startSub(stage, key) {
      stopSub();
      sub.key = key;
      const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      sub.pc = pc; sub.stream = new MediaStream();
      // Görüntü Bekçisi (izleyici): uygunsuz kare → kartta/tam ekranda görüntü gizlenir + bildirim
      sub.gb = gbIzle(video, { tur: 'dj', id: stage.session_id, kisi: stage.dj_user_id, notYok: true });
      pc.ontrack = ev => {
        sub.stream.getTracks().filter(t => t.kind === ev.track.kind).forEach(t => sub.stream.removeTrack(t));
        sub.stream.addTrack(ev.track);
        video.srcObject = sub.stream; levelSrc = null;
        video.muted = !unlocked;
        video.play().catch(() => {});
        h.onChange(api_());
      };
      // Kopma/donma: izleme bağlantısı baştan kurulur
      sub.bekci = rtcBekci(pc, { gelen: true, baglandi: subBek.sifirla, kurtar: () => {
        if (sub.pc !== pc) return;
        sub.key = '';
        setTimeout(() => syncMedia(null), subBek.sonraki());
      } });
      const s = await media({ op: 'session', kind: 'sub' });
      if (sub.pc !== pc) return;
      sub.session = s.session_id;
      const r = await media({ op: 'pull', session_id: s.session_id, kalite: document.hidden ? 'q' : 'f', tracks: stage.tracks.map(t => ({ session_id: stage.session_id, trackName: t.trackName })) });
      if (!r.offer || sub.pc !== pc) return;
      await pc.setRemoteDescription(r.offer);
      await pc.setLocalDescription(await pc.createAnswer());
      await media({ op: 'renegotiate', kind: 'sub', session_id: s.session_id, answer: pc.localDescription });
      // Görüntü izinin mid'i: arka plana geçince hafif katmana inmek için (ses aynen sürer — müzik dinlenmeye devam eder)
      const vz = (r.tracks || []).find(t => !t.error && /^dj-video-/.test(String(t.trackName || '')));
      sub.vMid = vz ? vz.mid : null; sub.vName = vz ? vz.trackName : null; sub.kalite = r.kalite || 'f';
    }
    // BÜTÇE: arka plan → 'q', ön plan → 'f' (kalabalıkta sunucu 'f' vermez)
    function katman(k) {
      if (!sub.pc || !sub.session || !sub.vMid || sub.kalite === k) return;
      sub.kalite = k;
      media({ op: 'layer', session_id: sub.session, mid: sub.vMid, trackName: sub.vName, kalite: k })
        .then(r => { if (r && r.kalite) sub.kalite = r.kalite; }).catch(() => { sub.kalite = ''; });
    }
    document.addEventListener('visibilitychange', () => katman(document.hidden ? 'q' : 'f'));
    let mediaBusy = Promise.resolve();
    function syncMedia() {
      const stage = st && st.stage;
      const me = st && st.me;
      const want = stage && stage.on && stage.session_id && (stage.tracks || []).length && !(me && me.is_live_dj) && st.sfu_configured;
      const key = want ? stage.session_id + '|' + stage.tracks.map(t => t.trackName).join(',') : '';
      if (key !== sub.key) mediaBusy = mediaBusy.then(() => key ? startSub(stage, key) : stopSub()).catch(e => { sub.key = ''; console.warn('[DJ izleme]', e); });
      // sahneden indirilen DJ'nin yayını kapanır
      if (pub.pc && !(me && me.is_live_dj)) { stopPub(); if (stage && !stage.on) h.toast(tx('dj.youStopped')); }
    }

    /* ---------- yayın (DJ) ---------- */
    const pub = { pc: null, session: null, stream: null, aTx: null, vTx: null, facing: 'user', starting: false, bekci: null, yenileniyor: false };
    function stereo(sdp) {
      const m = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp);
      if (!m) return sdp;
      const pt = m[1], re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
      const extra = 'stereo=1;sprop-stereo=1;maxaveragebitrate=' + AUDIO_BPS + ';useinbandfec=1';
      if (re.test(sdp)) return sdp.replace(re, (all, p) => 'a=fmtp:' + pt + ' ' + p.split(';').filter(x => !/^(stereo|sprop-stereo|maxaveragebitrate|useinbandfec)=/.test(x)).concat(extra).join(';'));
      return sdp.replace(m[0], m[0] + '\r\na=fmtp:' + pt + ' ' + extra);
    }
    async function startPub(ready) {
      if (pub.pc || pub.starting) return;
      if (!navigator.mediaDevices || !window.RTCPeerConnection) throw new Error(tx('dj.unsupported'));
      if (!st || !st.sfu_configured) throw new Error(tx('dj.serverMissing'));
      pub.starting = true;
      let pcYeni = null;
      try {
        let stream = ready;
        if (!stream) { status(tx('dj.permission')); stream = await getMedia(); status(''); }
        const a = stream.getAudioTracks()[0], v = stream.getVideoTracks()[0];
        try { a.contentHint = 'music'; } catch (_) {}
        try { v.contentHint = 'motion'; } catch (_) {}
        const vOut = v;
        const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
        pcYeni = pc;
        pub.aTx = pc.addTransceiver(a, { direction: 'sendonly', streams: [stream] });
        // BÜTÇE: iki katman ('f' tam, 'q' hafif ~250 kbps); izleyiciye hangisi gideceğini sunucu seçer (kalabalık / arka plan)
        pub.sc = false;
        try {
          pub.vTx = pc.addTransceiver(vOut, { direction: 'sendonly', streams: [stream], sendEncodings: [
            { rid: 'f', maxBitrate: VIDEO_BPS, maxFramerate: 24 }, { rid: 'q', scaleResolutionDownBy: 2, maxBitrate: 250000, maxFramerate: 15 }] });
          pub.sc = (pub.vTx.sender.getParameters().encodings || []).length >= 2;
        } catch (_) {
          pub.vTx = pc.addTransceiver(vOut, { direction: 'sendonly', streams: [stream], sendEncodings: [{ maxBitrate: VIDEO_BPS, maxFramerate: 24 }] });
        }
        try { const p = pub.aTx.sender.getParameters(); p.encodings = (p.encodings && p.encodings.length ? p.encodings : [{}]).map(e => Object.assign(e, { maxBitrate: AUDIO_BPS, priority: 'high', networkPriority: 'high' })); await pub.aTx.sender.setParameters(p); } catch (_) {}
        const s = await media({ op: 'session', kind: 'pub' });
        const offer = await pc.createOffer();
        offer.sdp = stereo(offer.sdp);
        await pc.setLocalDescription(offer);
        const r = await media({ op: 'publish', session_id: s.session_id, offer: pc.localDescription,
          tracks: [{ mid: pub.aTx.mid, kind: 'audio' }, { mid: pub.vTx.mid, kind: 'video', sc: pub.sc }] });
        if (r.answer) await pc.setRemoteDescription(r.answer);
        Object.assign(pub, { pc, session: s.session_id, stream });
        // Bağlantı koparsa/donarsa yayın BİTMEZ: kamera+mikrofon korunur, bağlantı yeniden kurulur (izleyiciler yeni izi çeker)
        pub.bekci = rtcBekci(pc, { gelen: false, baglandi: pubBek.sifirla, kurtar: () => yayinYenile() });
        // DJ kendini kartta görür (sesi kendine çalınmaz)
        video.srcObject = new MediaStream([vOut]); video.muted = true; video.play().catch(() => {});
        if (!pub.gb) pub.gb = gbIzle(video, { tur: 'dj', id: s.session_id, kendi: true, notKap: root, uyari: m => h.toast(m) }); // kendi kameram
        levelSrc = null;
        h.onChange(api_());
      } catch (e) {
        // Yeniden bağlanırken hata: akış (kamera/mikrofon) KAPATILMAZ, yalnız yarım bağlantı kapanır; yayinKur tekrar dener
        if (pub.yenileniyor) { try { if (pcYeni) pcYeni.close(); } catch (_) {} Object.assign(pub, { pc: null, aTx: null, vTx: null }); }
        else stopPub();
        throw e;
      } finally { pub.starting = false; }
    }
    // Kamera + mikrofon: önce müzik ayarlarıyla, cihaz desteklemezse sade ayarlarla; hata nedenini anlaşılır yazar
    async function getMedia() {
      const slow = setTimeout(() => status(tx('dj.permHelp')), 8000);
      try {
        try { return await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: VIDEO(pub.facing) }); }
        catch (e) {
          if (!e || !['OverconstrainedError', 'TypeError', 'NotReadableError'].includes(e.name)) throw e;
          return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: { facingMode: pub.facing } });
        }
      } catch (e) {
        const key = { NotAllowedError: 'dj.permDenied', SecurityError: 'dj.permDenied', PermissionDeniedError: 'dj.permDenied',
          NotFoundError: 'dj.noDevice', DevicesNotFoundError: 'dj.noDevice', OverconstrainedError: 'dj.noDevice',
          NotReadableError: 'dj.deviceBusy', TrackStartError: 'dj.deviceBusy', AbortError: 'dj.deviceBusy' }[e && e.name];
        throw new Error(key ? tx(key) : (e && e.message) || tx('dj.failed'));
      } finally { clearTimeout(slow); }
    }
    // DJ panelinde kalıcı durum satırı (panel kapalıysa kısa bildirim)
    function status(text) {
      const el = document.getElementById('djStatus');
      if (el) { el.textContent = text || ''; el.hidden = !text; }
      else if (text) h.toast(text);
    }
    function yayinYenile() {
      if (!pub.pc || !pub.stream) return;
      const stream = pub.stream;
      try { if (pub.bekci) pub.bekci(); } catch (_) {}
      try { pub.pc.close(); } catch (_) {}
      Object.assign(pub, { pc: null, session: null, aTx: null, vTx: null, bekci: null, yenileniyor: true });
      pub.stream = stream;
      status(tx('dj.connecting'));
      setTimeout(() => yayinKur(), pubBek.sonraki());
    }
    async function yayinKur() {
      if (!pub.yenileniyor || pub.pc || pub.starting) return;
      const stream = pub.stream, me = st && st.me;
      const live = stream && stream.getTracks().every(t => t.readyState === 'live');
      if (!live || !(me && me.is_live_dj)) { pub.yenileniyor = false; stopPub(); h.onChange(api_()); return; }
      pub.stream = null; // startPub önceki akışı yeniden kullanır
      try { await startPub(stream); pub.yenileniyor = false; status(''); }
      catch (e) { pub.stream = stream; setTimeout(() => yayinKur(), pubBek.sonraki()); }
    }
    function stopPub() {
      try { if (pub.bekci) pub.bekci(); } catch (_) {}
      try { if (pub.gb) pub.gb(); } catch (_) {}
      // (sanal sahne kaldırıldı; disko ışığı Lounge zemininde)
      pub.yenileniyor = false;
      try { if (pub.pc) pub.pc.close(); } catch (_) {}
      if (pub.stream) pub.stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      const had = !!pub.pc;
      Object.assign(pub, { pc: null, session: null, stream: null, aTx: null, vTx: null, bekci: null, gb: null });
      if (had && !sub.pc) { video.srcObject = null; levelSrc = null; }
    }
    async function flipCamera() {
      if (!pub.vTx || !pub.stream) return;
      const next = pub.facing === 'user' ? 'environment' : 'user';
      const v = (await navigator.mediaDevices.getUserMedia({ video: VIDEO(next), audio: false })).getVideoTracks()[0];
      const old = pub.stream.getVideoTracks()[0];
      await pub.vTx.sender.replaceTrack(v); video.srcObject = new MediaStream([v]); video.play().catch(() => {});
      if (old) { pub.stream.removeTrack(old); try { old.stop(); } catch (_) {} }
      pub.stream.addTrack(v); pub.facing = next;
    }

    /* ---------- ses seviyesi (kart titreşimi ve neon kutular DJ'nin müziğiyle oynar) ---------- */
    let levelSrc = null, levelNode = null, levelBuf = null;
    function levels(actx) {
      if (!actx) return null;
      const stream = pub.stream || sub.stream;
      if (!stream || !stream.getAudioTracks().length) return null;
      if (levelSrc !== stream) {
        try {
          const src = actx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
          levelNode = actx.createAnalyser(); levelNode.fftSize = 512; levelNode.smoothingTimeConstant = .78;
          src.connect(levelNode); levelBuf = new Uint8Array(levelNode.frequencyBinCount); levelSrc = stream;
        } catch (_) { levelNode = null; levelSrc = stream; }
      }
      return levelNode ? { analyser: levelNode, freq: levelBuf } : null;
    }

    /* ---------- dışarıya açılan durum ---------- */
    function isOn() { return !!(st && st.stage && st.stage.on); }
    function isMe() { return !!(st && st.me && st.me.is_live_dj); }
    function hasFrames() { return video.srcObject && video.readyState >= 2 && video.videoWidth > 0 && !video.classList.contains('rgb-gizli'); } // Görüntü Bekçisi gizlediyse kart görüntüsüz
    function api_() {
      return { on: isOn(), me: isMe(), publishing: !!pub.pc, unlocked, audio: !!(sub.stream && sub.stream.getAudioTracks().length),
        stage: st && st.stage, viewers: st ? st.viewers : 0, isMod: !!(st && st.me && st.me.is_mod), mod: st && st.mod, djStatus: st && st.me && st.me.dj ? st.me.dj.status : null };
    }
    function cardInfo() {
      if (!isOn()) return null;
      const s = st.stage;
      return { video: hasFrames() ? video : null, mirror: isMe() && pub.facing === 'user', name: s.stage_name, title: s.title,
        gifts: s.gifts_total, viewers: st.viewers, liveLabel: tx('dj.liveDj'), waitText: isMe() && !pub.pc ? tx('dj.reconnectHint') : tx('dj.connecting') };
    }
    function audioActive() { return isOn() && (isMe() ? !!pub.stream : (unlocked && !!sub.stream)); }
    function unlock() {
      unlocked = true;
      video.muted = isMe();
      video.play().catch(() => {});
      if (fsVideo) fsVideo.play().catch(() => {});
    }

    /* ---------- sohbet gönderme ---------- */
    async function send(o) {
      try {
        if (o.t === 'chat') { await api('POST', { action: 'chat', text: o.text, kind: o.kind === 'req' ? 'req' : 'msg' }); refresh(); }
        else if (o.t === 'react') { h.floatReact(o.e); await api('POST', { action: 'react', emoji: o.e }); }
      } catch (e) { h.toast(e.message); }
    }

    /* ---------- hediye ---------- */
    let giftsLoaded = null, wallet = 0;
    function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(tx('dj.failed'))); document.head.appendChild(s); }); }
    function ensureGifts() {
      if (!giftsLoaded) giftsLoaded = (async () => {
        if (!window.RingoHediye) await loadScript('/assets/ringo-hediye.js?v=8');
        const d = await api('GET', null, { gifts: '1' });
        wallet = Number(d.wallet_balance || 0);
        window.RingoHediye.katalog(d.gifts || []);
        return window.RingoHediye;
      })().catch(e => { giftsLoaded = null; throw e; });
      return giftsLoaded;
    }
    async function playGift(m) {
      try { const H = await ensureGifts(); H.oynat(m.meta.gift_code, { kimden: m.user_id === st.me.user_id ? tx('dj.you') : m.name, kime: m.meta.dj || 'DJ' }); } catch (_) {}
    }
    async function openGift() {
      if (!isOn()) return h.toast(tx('dj.noDj'));
      if (isMe()) return;
      try {
        const H = await ensureGifts();
        const s = st.stage;
        H.panelAc({ bakiye: wallet, hedefler: [{ id: s.dj_user_id, ad: s.stage_name }], hedef: s.dj_user_id,
          gonder: async hd => {
            const key = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '') + 'dj';
            try { const d = await api('POST', { action: 'gift', gift_code: hd.id, quantity: 1, idempotency_key: key }); if (typeof d.balance === 'number') wallet = d.balance; }
            catch (e) { const er = new Error(e.message); er.bakiye = wallet; throw er; }
            refresh();
            return { bakiye: wallet };
          } });
      } catch (e) { h.toast(e.message); }
    }

    /* ---------- sayfalar (alttan açılan sayfalar lounge.js'teki ortak düzeni kullanır) ---------- */
    let modal = null;
    const close = () => { modal = null; h.closeSheet(); };
    function sheet(kind, html, bind) { modal = kind; h.openSheet('dj-' + kind, html, sh => { sh.querySelectorAll('[data-close]').forEach(b => b.onclick = close); if (bind) bind(sh); }, () => { modal = null; }); }
    const fmtDate = d => { try { return new Date(d).toLocaleString(document.documentElement.lang || 'tr', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); } catch (_) { return String(d); } };
    function busyBtn(b, fn) { return async () => { b.disabled = true; try { await fn(); } catch (e) { const el = document.getElementById('djStatus'); if (el) status(e.message); else h.toast(e.message); } finally { b.disabled = false; } }; }

    let panelLast = '';
    const panelSig = () => { if (!st) return ''; const d = st.me.dj; return [d && d.status, d && d.banned_until, st.me.is_live_dj, st.stage.on, st.stage.on && st.stage.dj_user_id, pub.pc ? 1 : 0].join('|'); };
    function openPanel() {
      if (!st) return h.toast(tx('dj.failed'));
      panelLast = panelSig();
      const me = st.me, dj = me.dj, s = st.stage;
      let body = '';
      if (me.is_live_dj) {
        body = `<p class="rl-dj-ok">● ${esc(tx('dj.youAreLive'))}${s.title ? ' · ' + esc(s.title) : ''}</p>
          <p>${esc(tx('dj.tips'))}</p>
          <p class="rl-dj-warn" id="djStatus" hidden></p>
          ${pub.pc ? '' : `<button class="rl-btn" data-a="reconnect">${esc(tx('dj.reconnect'))}</button>`}
          <div class="rl-row"><button class="rl-btn ghost" data-a="flip" ${pub.pc ? '' : 'disabled'}>${esc(tx('dj.flipCamera'))}</button>
          <button class="rl-btn ghost rl-danger" data-a="end">${esc(tx('dj.endLive'))}</button></div>`;
      } else if (!dj || dj.status === 'rejected') {
        body = `<div class="rl-dj-hero"><i></i><b>RINGO DJ SAHNESİ</b><span>Canlı çal · Kendini tanıt · Hediye kazan</span></div>
          <ul class="rl-dj-perks"><li><em>🎧</em>Lounge'un sahnesi senin: görüntülü canlı yayın + müzik, mekânda çalar gibi</li>
          <li><em>🎁</em>Dinleyiciler yayının sırasında sana hediye gönderir</li>
          <li><em>📣</em>Sahne adın kartta görünür; kendi reklamını yaparsın</li></ul>
          <p>${esc(tx('dj.applyIntro'))}</p>${dj ? `<p class="rl-dj-warn">${esc(tx('dj.rejected'))}</p>` : ''}
          <label class="rl-field"><span>${esc(tx('dj.stageName'))}</span><input id="djN" maxlength="32" value="${esc(dj ? dj.stage_name : '')}"></label>
          <label class="rl-field"><span>${esc(tx('dj.bio'))}</span><textarea id="djB" maxlength="300"></textarea></label>
          <label class="rl-check"><input type="checkbox" id="djR"><span>${esc(tx('dj.acceptRules'))} <a href="/yasal/platform-kurallari.html" target="_blank" rel="noopener">${esc(tx('dj.rulesLink'))}</a></span></label>
          <button class="rl-btn" data-a="apply">${esc(tx('dj.apply'))}</button>`;
      } else if (dj.status === 'pending') {
        body = `<p>${esc(tx('dj.pending'))}</p>`;
      } else if (dj.status === 'closed') {
        body = `<p class="rl-dj-warn">${esc(tx('dj.closed'))}</p>`;
      } else if (dj.banned_until) {
        body = `<p class="rl-dj-warn">${esc(tx('dj.bannedUntil', { date: fmtDate(dj.banned_until) }))}</p>`;
      } else {
        const busy = s.on && !me.is_live_dj;
        body = `${dj.strikes ? `<p class="rl-dj-warn">${esc(tx('dj.strikes', { n: dj.strikes }))}</p>` : ''}
          <p>${esc(tx('dj.tips'))}</p>
          ${busy ? `<p class="rl-dj-warn">${esc(tx('dj.busy', { name: s.stage_name }))}</p>` : ''}
          <label class="rl-field"><span>${esc(tx('dj.goLiveTitle'))}</span><input id="djT" maxlength="80"></label>
          <p class="rl-dj-warn" id="djStatus" hidden></p>
          <button class="rl-btn" data-a="live" ${busy ? 'disabled' : ''}>${esc(tx('dj.goLive'))}</button>`;
      }
      const title = dj && dj.status === 'approved' ? esc(dj.stage_name) : esc(tx('dj.panel'));
      sheet('panel', `<h3>🎧 ${title}</h3>${body}<div class="rl-row"><button class="rl-btn ghost" data-close>${esc(tx('lounge.close'))}</button></div>`, sh => {
        const on = (a, fn) => { const b = sh.querySelector('[data-a="' + a + '"]'); if (b) b.onclick = busyBtn(b, fn); };
        on('apply', async () => {
          const name = sh.querySelector('#djN').value.trim();
          if (!sh.querySelector('#djR').checked) throw new Error(tx('dj.mustAccept'));
          await api('POST', { action: 'apply', stage_name: name, bio: sh.querySelector('#djB').value, accept_rules: true });
          h.toast(tx('dj.applied')); await refresh();
        });
        on('live', async () => {
          if (!st.sfu_configured) throw new Error(tx('dj.serverMissing'));
          if (!navigator.mediaDevices || !window.RTCPeerConnection) throw new Error(tx('dj.unsupported'));
          // Önce kamera/mikrofon izni: izin gelmeden kimse sahnede "DJ yayında" görmesin
          status(tx('dj.permission'));
          const media = await getMedia();
          status('');
          try { await api('POST', { action: 'go_live', title: sh.querySelector('#djT').value }); }
          catch (e) { media.getTracks().forEach(t => t.stop()); throw e; }
          await refresh();
          try { await startPub(media); } catch (e) { media.getTracks().forEach(t => t.stop()); await api('POST', { action: 'end_live' }).catch(() => {}); await refresh(); throw e; }
          close(); h.toast(tx('dj.youAreLive'));
        });
        on('reconnect', async () => { if (pub.yenileniyor) { await yayinKur(); openPanel(); return; } await startPub(); openPanel(); });
        on('flip', async () => { await flipCamera(); });
        // DJ yayındayken kartın arkasında disko ışığı otomatik yanar (lounge-3d.js)
        on('end', async () => { stopPub(); await api('POST', { action: 'end_live' }); await refresh(); close(); });
      });
    }

    function openReport() {
      const s = st && st.stage;
      if (!s || !s.on) return h.openTrackReport();
      if (isMe()) return;
      sheet('report', `<h3>⚠️ ${esc(tx('dj.reportStream'))}</h3><p>${esc(s.stage_name)}</p>
        <div class="rl-dj-kinds">
          <label><input type="radio" name="djK" value="copyright" checked><span>${esc(tx('dj.kindCopyright'))}</span></label>
          <label><input type="radio" name="djK" value="conduct"><span>${esc(tx('dj.kindConduct'))}</span></label>
          <label><input type="radio" name="djK" value="other"><span>${esc(tx('dj.kindOther'))}</span></label>
        </div>
        <label class="rl-field"><span>${esc(tx('dj.reportNote'))}</span><textarea id="djX" maxlength="1000"></textarea></label>
        <button class="rl-btn" data-a="send">${esc(tx('dj.reportSend'))}</button>
        <div class="rl-row"><button class="rl-btn ghost" data-close>${esc(tx('lounge.close'))}</button></div>`, sh => {
        const b = sh.querySelector('[data-a="send"]');
        b.onclick = busyBtn(b, async () => {
          const kind = (sh.querySelector('input[name="djK"]:checked') || {}).value || 'other';
          await api('POST', { action: 'report', kind, text: sh.querySelector('#djX').value });
          close(); h.toast(tx('dj.reportThanks')); refresh();
        });
      });
    }
    async function reportTrack(body) { await api('POST', Object.assign({ action: 'report', kind: 'copyright' }, body)); }

    /* ---------- yönetim ---------- */
    let modLast = '';
    const modSig = () => st && st.mod ? [st.mod.pending, st.mod.reports, st.stage.on ? st.stage.dj_user_id : ''].join('|') : '';
    async function openMod() {
      if (!st || !st.me.is_mod) return;
      let d;
      try { d = await api('POST', { action: 'mod_list' }); } catch (e) { return h.toast(e.message); }
      modLast = modSig();
      const s = st.stage;
      const kindName = k => tx({ copyright: 'dj.kindCopyright', conduct: 'dj.kindConduct' }[k] || 'dj.kindOther');
      const empty = `<div class="rl-item"><div class="meta"><small>${esc(tx('dj.empty'))}</small></div></div>`;
      const html = `<h3>🛡 ${esc(tx('dj.manage'))}</h3>
        <div class="rl-sec">${esc(tx('dj.modLive'))}</div>
        ${s.on ? `<div class="rl-item now"><div class="meta"><b>${esc(s.stage_name)}</b><small>${esc(s.title || '')} · ${st.viewers} ${esc(tx('dj.viewers'))}</small></div></div>
          <div class="rl-row"><button class="rl-btn ghost" data-a="stop">${esc(tx('dj.modStop'))}</button><button class="rl-btn ghost rl-danger" data-a="strike">${esc(tx('dj.modStrike'))}</button></div>
          <p>${esc(tx('dj.strikeRule'))}</p>` : empty}
        <div class="rl-sec">${esc(tx('dj.modPending'))} (${d.pending.length})</div>
        <div class="rl-list">${d.pending.map(p => `<div class="rl-item"><div class="meta"><b>${esc(p.stage_name)}</b><small>${esc(p.name)}${p.bio ? ' · ' + esc(p.bio) : ''}</small></div>
          <button data-u="${esc(p.user_id)}" data-d="approve">${esc(tx('dj.approve'))}</button><button class="del" data-u="${esc(p.user_id)}" data-d="reject">${esc(tx('dj.reject'))}</button></div>`).join('') || empty}</div>
        <div class="rl-sec">${esc(tx('dj.modReports'))} (${d.reports.length})</div>
        <div class="rl-list">${d.reports.map(r => `<div class="rl-item"><div class="meta"><b>${esc(kindName(r.kind))} · ${esc(r.stage_name || r.track || '—')}</b>
          <small>${esc(r.reporter_name)}${r.contact ? ' · ' + esc(r.contact) : ''} · ${esc(fmtDate(r.created_at))}${r.body ? '<br>' + esc(r.body) : ''}</small></div>
          <button data-r="${esc(r.id)}">${esc(tx('dj.dismiss'))}</button></div>`).join('') || empty}</div>
        <div class="rl-sec">${esc(tx('dj.modDjs'))} (${d.djs.length})</div>
        <div class="rl-list">${d.djs.map(x => `<div class="rl-item"><div class="meta"><b>${esc(x.stage_name)}</b><small>${esc(x.name)} · ${esc(tx('dj.strikes', { n: x.strikes }))}${x.status === 'closed' ? ' · ' + esc(tx('dj.closedShort')) : ''}</small></div>
          ${x.status === 'closed' ? `<button data-u="${esc(x.user_id)}" data-d="reopen">${esc(tx('dj.reopen'))}</button>` : `<button class="del" data-u="${esc(x.user_id)}" data-d="close">${esc(tx('dj.closeDj'))}</button>`}</div>`).join('') || empty}</div>
        <div class="rl-row"><button class="rl-btn ghost" data-close>${esc(tx('lounge.close'))}</button></div>`;
      sheet('mod', html, sh => {
        sh.querySelectorAll('[data-d]').forEach(b => b.onclick = busyBtn(b, async () => { await api('POST', { action: 'dj_decide', user_id: b.dataset.u, decision: b.dataset.d }); await refresh(); openMod(); }));
        sh.querySelectorAll('[data-r]').forEach(b => b.onclick = busyBtn(b, async () => { await api('POST', { action: 'report_resolve', id: b.dataset.r, status: 'dismissed' }); await refresh(); openMod(); }));
        const stop = (a, strike) => { const b = sh.querySelector('[data-a="' + a + '"]'); if (b) b.onclick = busyBtn(b, async () => {
          const r = await api('POST', { action: 'mod_stop', strike });
          if (strike) h.toast(tx('dj.strikeResult', { n: r.strikes }));
          await refresh(); openMod();
        }); };
        stop('stop', false); stop('strike', true);
      });
    }
    // Google Play UGC kuralı: herkes sohbet mesajını şikâyet edebilmeli ve yazanı engelleyebilmeli
    function uyeMesaj(m) {
      if (!window.RingoSikayet || !m.user_id || (st && st.me && st.me.user_id === m.user_id)) return;
      sheet('msg', `<h3>${esc(m.name || '')}</h3><p>${esc(m.text || '')}</p>
        <button class="rl-btn ghost" data-a="rep">🚩 Mesajı şikâyet et</button>
        <button class="rl-btn ghost rl-danger" data-a="blk">⛔ Kişiyi engelle</button>
        <div class="rl-row"><button class="rl-btn ghost" data-close>${esc(tx('lounge.close'))}</button></div>`, sh => {
        sh.querySelector('[data-a="rep"]').onclick = () => { close(); window.RingoSikayet.ac({ tur: 'lounge_mesaj', id: String(m.id), uid: m.user_id, ad: m.name }); };
        sh.querySelector('[data-a="blk"]').onclick = () => { close(); window.RingoSikayet.engelle({ id: m.user_id, ad: m.name }); };
      });
    }
    function messageTapped(m) {
      if (!m || !m.id) return;
      if (!st || !st.me.is_mod) return uyeMesaj(m);
      sheet('msg', `<h3>${esc(m.name || '')}</h3><p>${esc(m.text || '')}</p>
        <button class="rl-btn ghost rl-danger" data-a="hide">${esc(tx('dj.hideMsg'))}</button>
        <div class="rl-row"><button class="rl-btn ghost" data-close>${esc(tx('lounge.close'))}</button></div>`, sh => {
        const b = sh.querySelector('[data-a="hide"]');
        b.onclick = busyBtn(b, async () => { await api('POST', { action: 'hide_msg', id: m.id }); h.removeMsg(m.id); close(); });
      });
    }

    /* ---------- tam ekran ---------- */
    let fs = null, fsVideo = null, fsRaf = 0;
    function fullscreen() {
      if (!isOn() || fs) return;
      fs = document.createElement('div'); fs.className = 'rl-djfs';
      fs.innerHTML = `<video playsinline muted autoplay></video>
        <div class="rl-djfs-top"><button class="rl-djfs-back" aria-label="${esc(tx('common.back'))}"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
          <div class="rl-djfs-who"><span class="rl-djfs-live"><i></i>${esc(tx('dj.liveDj'))}</span><b></b><small></small></div></div>
        <div class="rl-djfs-chat"></div>
        <div class="rl-djfs-bar"><button data-a="gift">🎁 ${esc(tx('dj.gift'))}</button><button data-a="report">⚠️ ${esc(tx('dj.report'))}</button></div>`;
      root.appendChild(fs); document.body.classList.add('rl-djfs-open');
      fsVideo = fs.querySelector('video');
      const bar = fs.querySelector('.rl-djfs-bar');
      if (isMe()) bar.innerHTML = `<button data-a="panel">🎧 ${esc(tx('dj.panel'))}</button>`;
      bar.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; ({ gift: openGift, report: openReport, panel: openPanel })[b.dataset.a](); });
      fs.querySelector('.rl-djfs-back').onclick = closeFs;
      const tick = () => {
        if (!fs) return;
        if (!isOn()) { closeFs(); return; }
        if (fsVideo.srcObject !== video.srcObject) { fsVideo.srcObject = video.srcObject; fsVideo.play().catch(() => {}); }
        fsVideo.classList.toggle('rgb-gizli', video.classList.contains('rgb-gizli'));
        fsVideo.classList.toggle('mirror', isMe() && pub.facing === 'user');
        const vw = fsVideo.videoWidth, vh = fsVideo.videoHeight;
        fsVideo.classList.toggle('fill', !!(vw && vh && (vh > vw) === (fs.clientHeight > fs.clientWidth)));
        const s = st.stage;
        fs.querySelector('.rl-djfs-who b').textContent = s.stage_name;
        fs.querySelector('.rl-djfs-who small').textContent = (s.title ? s.title + ' · ' : '') + st.viewers + ' ' + tx('dj.viewers') + (s.gifts_total ? ' · 🎁 ' + Number(s.gifts_total).toLocaleString() : '');
        fsRaf = setTimeout(tick, 500);
      };
      tick();
      h.mirrorChat(fs.querySelector('.rl-djfs-chat'));
      try { history.pushState({ rlDjFs: 1 }, ''); } catch (_) {}
    }
    function closeFs(fromPop) {
      if (!fs) return;
      clearTimeout(fsRaf); h.mirrorChat(null);
      fs.remove(); fs = null; fsVideo = null; document.body.classList.remove('rl-djfs-open');
      if (fromPop !== true) { try { if (history.state && history.state.rlDjFs) history.back(); } catch (_) {} }
    }
    window.addEventListener('popstate', () => { if (fs) closeFs(true); });

    /* ---------- başlat ---------- */
    connectEvents();
    refresh().finally(schedule);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.addEventListener('pagehide', () => { stopped = true; try { rt && rt.close(1000, 'bye'); } catch (_) {} stopPub(); stopSub(); try { live && live.disconnect && live.disconnect(); } catch (_) {} });

    return {
      ready: () => ready, isOn, isMe, cardInfo, audioActive, levels, unlock, send, state: api_,
      openPanel, openMod, openGift, openReport, reportTrack, fullscreen, messageTapped, refresh,
      get unlocked() { return unlocked; }
    };
  }

  window.RingoDJStage = Object.freeze({ create });
})();

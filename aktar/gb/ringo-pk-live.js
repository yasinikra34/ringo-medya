/* RİNGO LIVE PK — canlı görünüm (TikTok PK düzeni)
   İki yarışmacı yan yana dikey görüntü; sohbet görüntünün altından akar; hediye animasyonları tam ekranın üstünde.
   Görüntü Cloudflare Realtime SFU üzerinden gider (DJ sahnesiyle aynı altyapı): odadaki herkes iki kamerayı da izler.
   Tasarım kuralı: görüntü, sohbet ve hediyeler öne çıkar; düğme, kart, bildirim ne varsa küçük.
     RingoPkLive.open({ room, user, bg, number, onClose })   RingoPkLive.close()
   Sunucu: /api/pk/match · /api/pk/media · /api/pk/likes · /api/pk/gifts · /api/rooms/:id/messages · /api/rooms/:id/leave
*/
(function () {
  'use strict';
  if (window.RingoPkLive) return;

  var ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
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
  var subBek = beklemeSayaci(), pubBek = beklemeSayaci();
  var VIDEO = function (facing) { return { width: { ideal: 720 }, height: { ideal: 960 }, frameRate: { ideal: 24, max: 30 }, facingMode: facing }; };
  var VIDEO_BPS = 650000;
  // BÜTÇE: iki katman — 'f' tam, 'q' hafif (yarı çözünürlük, ~200 kbps). İzleyiciye sunucu 'q' gönderir (lib/sfu-katman.js).
  // Tarayıcı çoklu katmanı desteklemezse tek katmana düşer (sc:false → sunucu katman seçmez).
  function scVideo(pc, v, streams) {
    try {
      var tx = pc.addTransceiver(v, { direction: 'sendonly', streams: streams, sendEncodings: [
        { rid: 'f', maxBitrate: VIDEO_BPS, maxFramerate: 24 },
        { rid: 'q', scaleResolutionDownBy: 2, maxBitrate: 200000, maxFramerate: 15 }] });
      var enc = (tx.sender.getParameters().encodings || []);
      return { tx: tx, sc: enc.length >= 2 };
    } catch (e) {
      return { tx: pc.addTransceiver(v, { direction: 'sendonly', streams: streams, sendEncodings: [{ maxBitrate: VIDEO_BPS, maxFramerate: 24 }] }), sc: false };
    }
  }
  var GIZLI_BIRAK = 45000; // BÜTÇE: uygulama 45 sn arka planda kalırsa izleme bağlantısı kapanır, dönünce yeniden kurulur

  var css = '' +
'.pkl{position:fixed;inset:0;z-index:2147480000;overflow:hidden;background:#07040c;color:#f3ecfb;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;-webkit-user-select:none;user-select:none;touch-action:manipulation}' +
'.pkl *{box-sizing:border-box}.pkl button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
'.pkl-bg{position:absolute;inset:0;background:radial-gradient(120% 70% at 50% 35%,#2a1046 0%,#120720 55%,#07040c 100%)}' +
'.pkl-top{position:absolute;z-index:6;left:0;right:0;top:0;height:calc(40px + env(safe-area-inset-top));padding:calc(6px + env(safe-area-inset-top)) 8px 0;display:flex;align-items:center;gap:6px}' +
'.pkl-ic{flex:0 0 auto;width:28px;height:28px;display:grid;place-items:center;padding:0;border:1px solid rgba(168,85,247,.45);border-radius:50%;background:rgba(12,6,20,.55);font-size:13px;line-height:1}' +
'.pkl-ic svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}' +
'.pkl-ic:active{transform:scale(.92)}.pkl-ic:disabled{opacity:.35}' +
'.pkl-room{min-width:0;display:flex;align-items:center;gap:6px;height:26px;padding:0 9px 0 8px;border-radius:999px;background:rgba(12,6,20,.55);border:1px solid rgba(168,85,247,.35)}' +
'.pkl-room b{font:800 11px/1 Georgia,serif;letter-spacing:.6px;color:#e9d5ff;white-space:nowrap}' +
'.pkl-room small{display:flex;align-items:center;gap:3px;font:700 10px/1 Arial,sans-serif;color:#cdbbe2}' +
'.pkl-room small svg{width:11px;height:11px;fill:none;stroke:currentColor;stroke-width:2}' +
'.pkl-viewers{flex:1;min-width:0;display:flex;justify-content:flex-end;align-items:center}' +
'.pkl-viewers img,.pkl-viewers span{width:22px;height:22px;margin-left:-6px;border-radius:50%;border:1.5px solid #1a0d29;object-fit:cover;background:#2a1640;display:grid;place-items:center;font:700 9px/1 Arial,sans-serif;color:#e9d5ff}' +
'.pkl-score{position:absolute;z-index:5;left:6px;right:6px;top:calc(42px + env(safe-area-inset-top));height:16px;display:flex;border-radius:999px;overflow:hidden;border:1px solid rgba(168,85,247,.5);background:#120a1c}' +
'.pkl-score i{display:flex;align-items:center;min-width:34px;height:100%;padding:0 7px;font:800 10px/1 Arial,sans-serif;font-style:normal;color:#fff;transition:flex-basis .5s ease;white-space:nowrap}' +
'.pkl-score .b1{flex:1 1 50%;background:linear-gradient(90deg,#5b21b6,#a855f7);justify-content:flex-start}' +
'.pkl-score .b2{flex:1 1 50%;background:linear-gradient(90deg,#8a6a24,#c9a14a);justify-content:flex-end;color:#1b1106}' +
'.pkl-split{position:absolute;z-index:2;left:0;right:0;top:calc(60px + env(safe-area-inset-top));bottom:calc(46px + env(safe-area-inset-bottom));display:grid;grid-template-columns:1fr 1fr;gap:2px;background:rgba(168,85,247,.55)}' +
'.pkl-side{position:relative;overflow:hidden;background:radial-gradient(circle at 50% 35%,#2a1640,#0d0716 70%)}' +
'.pkl-split:after{content:"";position:absolute;z-index:1;left:0;right:0;bottom:0;height:40%;pointer-events:none;background:linear-gradient(180deg,rgba(7,4,12,0),rgba(7,4,12,.72))}' +
'.pkl-side video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;opacity:0;transition:opacity .3s}' +
'.pkl-side.live video{opacity:1}.pkl-side video.mirror{transform:scaleX(-1)}' +
'.pkl-ph{position:absolute;inset:0 0 30% 0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;pointer-events:none}' +
'.pkl-side.live .pkl-ph{display:none}' +
'.pkl-ph .av{width:58px;height:58px;border-radius:50%;object-fit:cover;border:2px solid rgba(168,85,247,.7);background:#24133a;display:grid;place-items:center;font:800 22px/1 Georgia,serif;color:#e9d5ff}' +
'.pkl-ph small{font:600 10px/1.3 Arial,sans-serif;color:#cdbbe2;text-align:center;padding:0 8px}' +
'.pkl-name{position:absolute;z-index:2;left:5px;top:6px;max-width:calc(100% - 10px);display:flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:999px;background:rgba(7,4,12,.55);font:700 10px/1 Arial,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
'.pkl-name i{width:6px;height:6px;border-radius:50%;background:#6b5a80;flex:0 0 auto}.pkl-side.live .pkl-name i{background:#ef4444;box-shadow:0 0 0 2px rgba(239,68,68,.25)}' +
'.pkl-name em{font-style:normal;opacity:.8}' +
'.pkl-side[data-side="2"] .pkl-name{left:auto;right:5px}.pkl-name{max-width:calc(100% - 50px)}' +
'.pkl-tools{position:absolute;z-index:3;right:5px;top:32px;display:flex;flex-direction:column;gap:5px}' +
'.pkl-tools .pkl-ic{width:26px;height:26px}.pkl-tools .pkl-ic.on{background:rgba(168,85,247,.55);border-color:#c084fc}' +
'.pkl-join{position:absolute;z-index:3;left:50%;top:58%;transform:translateX(-50%);height:24px;padding:0 11px;border-radius:999px;border:1px solid #c9a14a;background:linear-gradient(180deg,#9c7428,#6a4c16);color:#1b1106;font:800 10px/1 Arial,sans-serif;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,.45)}' +
'.pkl-join:disabled{opacity:.5}' +
'.pkl-tag{position:absolute;z-index:3;left:50%;top:35%;transform:translate(-50%,-50%);padding:4px 10px;border-radius:999px;font:900 11px/1 Arial,sans-serif;letter-spacing:.8px;background:rgba(7,4,12,.7);border:1px solid rgba(255,255,255,.25)}' +
'.pkl-tag.win{color:#fde68a;border-color:#c9a14a}.pkl-tag.lose{color:#cbd5e1}' +
'.pkl-timer{position:absolute;z-index:4;left:50%;top:calc(66px + env(safe-area-inset-top));transform:translateX(-50%);height:18px;padding:0 8px;display:flex;align-items:center;gap:4px;border-radius:999px;background:rgba(7,4,12,.7);border:1px solid rgba(168,85,247,.5);font:800 10px/1 ui-monospace,Menlo,monospace;letter-spacing:.5px;color:#f5e9ff}' +
'.pkl-timer b{font:900 9px/1 Arial,sans-serif;color:#c084fc;letter-spacing:.6px}' +
'.pkl-heart{position:absolute;z-index:4;pointer-events:none;font-size:22px;animation:pklHeart .9s ease-out forwards}' +
'@keyframes pklHeart{0%{transform:translate(-50%,-50%) scale(.4);opacity:0}25%{transform:translate(-50%,-60%) scale(1.15);opacity:1}100%{transform:translate(-50%,-160%) scale(.9);opacity:0}}' +
'.pkl-chat{position:absolute;z-index:3;left:0;right:48px;bottom:calc(46px + env(safe-area-inset-bottom));max-height:min(34dvh,300px);overflow-y:auto;padding:0 8px 4px;-webkit-mask-image:linear-gradient(180deg,transparent,#000 22px);mask-image:linear-gradient(180deg,transparent,#000 22px);scrollbar-width:none;overscroll-behavior:contain}' +
'.pkl-chat::-webkit-scrollbar{display:none}' +
'.pkl-msg{display:table;max-width:100%;margin:3px 0 0;padding:4px 8px;border-radius:12px;background:rgba(10,5,18,.45);font:500 12px/1.35 -apple-system,Arial,sans-serif;color:#f3ecfb;text-shadow:0 1px 2px rgba(0,0,0,.8);word-wrap:break-word;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}' +
'.pkl-msg b{font-weight:700;color:#d8b4fe;margin-right:4px}.pkl-msg.me b{color:#e9c46a}' +
'.pkl-msg.gift{background:linear-gradient(90deg,rgba(91,33,182,.55),rgba(10,5,18,.35));color:#fde68a}.pkl-msg.gift b{color:#fde68a}' +
'.pkl-msg.sys{background:rgba(10,5,18,.3);color:#cdbbe2;font-size:11px}' +
'.pkl-bar{position:absolute;z-index:6;left:0;right:0;bottom:0;padding:6px 8px calc(6px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:6px}' +
'.pkl-compose{flex:1;min-width:0;display:flex;align-items:center;height:32px;border-radius:999px;background:rgba(12,6,20,.6);border:1px solid rgba(168,85,247,.35)}' +
'.pkl-compose input{flex:1;min-width:0;height:100%;padding:0 12px;border:0;background:transparent;color:#fff;font:400 13px/1 -apple-system,Arial,sans-serif;outline:none}' +
'.pkl-compose input::placeholder{color:#9d8bb5}' +
'.pkl-compose button{width:30px;height:30px;border:0;background:transparent;color:#c084fc;display:grid;place-items:center}' +
'.pkl-compose button svg{width:16px;height:16px;fill:currentColor}' +
'.pkl-bar .pkl-ic{width:32px;height:32px;font-size:15px}' +
'.pkl-bar .pkl-gift{border-color:#c9a14a;background:radial-gradient(circle at 40% 35%,rgba(201,161,74,.45),rgba(12,6,20,.7))}' +
/* PK güçlendirmeleri */
'.pkl-x2{position:absolute;z-index:5;left:50%;top:calc(88px + env(safe-area-inset-top));transform:translateX(-50%);padding:4px 10px;border-radius:999px;font:900 12px/1 -apple-system,Segoe UI,sans-serif;color:#fff;white-space:nowrap;background:linear-gradient(90deg,#ff2bd6,#ff8a00);box-shadow:0 0 18px rgba(255,43,214,.7);animation:pklX2 .8s ease-in-out infinite alternate}' +
'.pkl-vs{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:space-between;padding:0 6%;background:radial-gradient(circle at 50% 45%,rgba(155,43,255,.35),rgba(7,4,12,.72));pointer-events:none;transition:opacity .5s}' +
'.pkl-vs.bitti{opacity:0}' +
'.pkl-vs-kisi{display:flex;flex-direction:column;align-items:center;gap:8px;width:34%;animation:pklVsSol .7s cubic-bezier(.2,.9,.2,1.2) both}' +
'.pkl-vs-kisi.sag{animation-name:pklVsSag}' +
'.pkl-vs-kisi img,.pkl-vs-kisi span{width:min(26vw,120px);height:min(26vw,120px);border-radius:50%;object-fit:cover;border:3px solid #ff2bd6;box-shadow:0 0 22px rgba(255,43,214,.8);background:#2a1a40;display:grid;place-items:center;color:#fff;font:900 40px sans-serif}' +
'.pkl-vs-kisi.sag img,.pkl-vs-kisi.sag span{border-color:#16a6ff;box-shadow:0 0 22px rgba(22,166,255,.8)}' +
'.pkl-vs-kisi b{max-width:100%;color:#fff;font:800 14px/1.2 -apple-system,Segoe UI,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 6px #000}' +
'.pkl-vs.carp .pkl-vs-kisi.sol{transform:translateX(-6px)}.pkl-vs.carp .pkl-vs-kisi.sag{transform:translateX(6px)}' +
'.pkl-vs-orta i{display:block;font-style:normal;color:#fff;font:900 64px/1 -apple-system,Segoe UI,sans-serif;text-shadow:0 0 20px #ff2bd6,0 0 40px #9b2bff;animation:pklSay .7s ease-out}' +
'.pkl-vs-orta i.vs{font-size:58px;color:#ffd400;-webkit-text-stroke:2px #ff2bd6;animation:pklVs .5s cubic-bezier(.2,.9,.2,1.3)}' +
'@keyframes pklVsSol{from{opacity:0;transform:translateX(-120%)}to{opacity:1;transform:none}}' +
'@keyframes pklVsSag{from{opacity:0;transform:translateX(120%)}to{opacity:1;transform:none}}' +
'@keyframes pklSay{from{opacity:0;transform:scale(2.2)}to{opacity:1;transform:scale(1)}}' +
'@keyframes pklVs{from{opacity:0;transform:scale(3)}to{opacity:1;transform:scale(1)}}' +
'.pkl-simsek{position:absolute;z-index:7;left:50%;top:42%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;pointer-events:none;animation:pklSim 2.6s ease-out forwards}' +
'.pkl-simsek i{font-style:normal;font-size:120px;line-height:1;filter:drop-shadow(0 0 22px #ffd400) drop-shadow(0 0 40px #ff2bd6)}' +
'.pkl-simsek b{margin-top:-6px;font:900 54px/1 -apple-system,Segoe UI,sans-serif;color:#fff;-webkit-text-stroke:2px #ff2bd6;text-shadow:0 0 18px #ffd400}' +
'.pkl-simsek small{margin-top:6px;padding:5px 12px;border-radius:999px;background:rgba(7,4,12,.75);color:#ffd400;font:800 12px/1 -apple-system,Segoe UI,sans-serif;letter-spacing:.4px}' +
'@keyframes pklSim{0%{opacity:0;transform:translate(-50%,-50%) scale(.3)}12%{opacity:1;transform:translate(-50%,-50%) scale(1.25)}22%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-60%) scale(1.05)}}' +
'@keyframes pklX2{from{transform:translateX(-50%) scale(1)}to{transform:translateX(-50%) scale(1.08)}}' +
'.pkl-bar .pkl-eldiven{position:relative;border-color:#ff2bd6;background:radial-gradient(circle at 40% 35%,rgba(255,43,214,.45),rgba(12,6,20,.7));padding:0}' +
'.pkl-bar .pkl-eldiven img{width:30px;height:30px;object-fit:contain}' +
'.pkl-bar .pkl-eldiven em{position:absolute;right:-3px;top:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#ffd400;color:#1d1230;font:900 10px/16px sans-serif;font-style:normal;text-align:center}' +
'.pkl-score i.eldivenli{box-shadow:inset 0 0 0 2px #ffd400,0 0 14px rgba(255,212,0,.8)}' +
'.pkl-carpan{position:absolute;z-index:6;top:calc(40px + env(safe-area-inset-top));font:900 22px/1 -apple-system,Segoe UI,sans-serif;color:#ffd400;text-shadow:0 0 10px rgba(255,43,214,.9),0 2px 0 #7a1a8c;pointer-events:none;animation:pklCarp 1.2s ease-out forwards}' +
'@keyframes pklCarp{from{opacity:1;transform:translateY(0) scale(.6)}30%{transform:translateY(-6px) scale(1.25)}to{opacity:0;transform:translateY(-28px) scale(1)}}' +
'.pkl-toast{position:absolute;z-index:7;left:50%;top:calc(88px + env(safe-area-inset-top));transform:translate(-50%,-6px);max-width:86vw;padding:5px 11px;border-radius:999px;background:rgba(12,6,20,.82);border:1px solid rgba(168,85,247,.45);font:600 11px/1.3 Arial,sans-serif;color:#f3ecfb;text-align:center;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}' +
'.pkl-toast.on{opacity:1;transform:translate(-50%,0)}' +
'.pkl-mod{border-color:rgba(239,68,68,.6)!important;font-size:12px!important}.pkl-mod[hidden]{display:none}' +
'.pkl-tag.dur{color:#fecaca;border-color:#f87171}' +
'.pkl-ms{position:absolute;z-index:9;inset:0;display:flex;align-items:flex-end;background:rgba(0,0,0,.5)}' +
'.pkl-ms>div{width:100%;padding:12px 12px calc(12px + env(safe-area-inset-bottom));border-radius:16px 16px 0 0;background:linear-gradient(180deg,#1d0f30,#0c0614);border-top:1px solid rgba(168,85,247,.55)}' +
'.pkl-ms b{display:block;font:800 13px/1.2 Georgia,serif;color:#e9d5ff;margin-bottom:8px}' +
'.pkl-ms input{width:100%;height:34px;margin-bottom:8px;padding:0 10px;border-radius:10px;border:1px solid rgba(168,85,247,.45);background:#0d0815;color:#fff;font:400 13px/1 Arial,sans-serif;outline:none}' +
'.pkl-ms button{display:block;width:100%;height:34px;margin-top:6px;border-radius:10px;border:1px solid rgba(168,85,247,.45);background:#160b24;font:700 12px/1 Arial,sans-serif}' +
'.pkl-ms button.r{background:linear-gradient(180deg,#b91c1c,#7f1d1d);border-color:#f87171}' +
'.pkl-sound{position:absolute;z-index:6;right:8px;top:calc(64px + env(safe-area-inset-top));height:22px;padding:0 8px;border-radius:999px;border:1px solid rgba(168,85,247,.45);background:rgba(12,6,20,.7);font:700 10px/1 Arial,sans-serif;display:none}' +
'.pkl.needs-sound .pkl-sound{display:block}' +
'body.pkl-open #rhBildirim{gap:7px;padding:4px 10px 4px 4px;font-size:11px;border-width:1px}body.pkl-open #rhBildirim img{width:24px;height:24px}' +
'body.pkl-open #rhPanel{padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top-width:1px}body.pkl-open #rhPanel .rh-tut{margin-bottom:8px}' +
'body.pkl-open #rhPanel .rh-ust{margin-bottom:8px}body.pkl-open #rhPanel .rh-ust b{font-size:14px}body.pkl-open #rhPanel .rh-bak{font-size:13px}' +
'body.pkl-open #rhPanel .rh-kime{margin-bottom:8px}body.pkl-open #rhPanel .rh-kime button{height:28px;font-size:12px;border-radius:9px;border-width:1px}' +
'body.pkl-open #rhPanel .rh-izgara{grid-template-columns:repeat(5,1fr);gap:6px;max-height:34vh}' +
'body.pkl-open .rh-kart{border-radius:10px;border-width:1px;padding-bottom:4px}body.pkl-open .rh-kart i{font-size:10px;margin:3px 2px 1px}body.pkl-open .rh-kart span{font-size:10px}' +
'body.pkl-open #rhPanel .rh-alt{margin-top:8px}body.pkl-open #rhPanel .rh-gonder{height:36px;font-size:14px;border-radius:11px}';

  var ICON = {
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    exit: '<svg viewBox="0 0 24 24"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 11l5-3v8l-5-3"/></svg>',
    flip: '<svg viewBox="0 0 24 24"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 4v4h-4M4 20v-4h4"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    micOff: '<svg viewBox="0 0 24 24"><path d="M15 10V6a3 3 0 0 0-5.8-1M9 9v2a3 3 0 0 0 4.6 2.5M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M3 20l18-8L3 4l2 7 9 1-9 1z"/></svg>'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(sec) { sec = Math.max(0, Number(sec) || 0); return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); }
  function num(n) { return (Number(n) || 0).toLocaleString('tr-TR'); }
  function api(path, opt) {
    opt = opt || {};
    return fetch(path, { method: opt.method || 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'Bağlantı hatası.'); e.status = r.status; e.data = d; throw e; } return d; }); });
  }
  function loadScript(src) { return new Promise(function (ok) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { ok(); }; document.head.appendChild(s); }); }

  var S = null; // açık oturum

  function open(o) {
    close();
    if (!document.getElementById('pklCss')) { var st = document.createElement('style'); st.id = 'pklCss'; st.textContent = css; document.head.appendChild(st); }
    var root = document.createElement('div');
    root.className = 'pkl';
    root.innerHTML =
      '<div class="pkl-bg"></div>' +
      '<header class="pkl-top"><button class="pkl-ic" data-a="back" aria-label="Geri">' + ICON.back + '</button>' +
        '<div class="pkl-room"><b>PK ' + esc(o.number || '') + '</b><small>' + ICON.eye + '<span data-k="vc">0</span></small></div>' +
        '<div class="pkl-viewers" data-k="viewers"></div>' +
        '<button class="pkl-ic pkl-mod" data-a="mod" aria-label="PK yayınını durdur (yönetim)" hidden>🛑</button>' +
        '<button class="pkl-ic" data-a="report" aria-label="Şikayet et / engelle">🚩</button>' +
        '<button class="pkl-ic" data-a="leave" aria-label="Odadan ayrıl">' + ICON.exit + '</button></header>' +
      '<div class="pkl-score"><i class="b1" data-k="s1">0</i><i class="b2" data-k="s2">0</i></div>' +
      '<section class="pkl-split">' + side(1) + side(2) + '</section>' +
      '<div class="pkl-timer"><b>PK</b><span data-k="timer">03:00</span></div>' +
      '<div class="pkl-x2" data-k="x2" hidden>⚡×2</div>' +
      '<button class="pkl-sound" data-a="sound">🔊 Sesi aç</button>' +
      '<section class="pkl-chat" data-k="feed"></section>' +
      '<footer class="pkl-bar"><form class="pkl-compose" data-k="form"><input name="body" maxlength="300" autocomplete="off" placeholder="Mesaj yaz…" enterkeyhint="send"><button type="submit" aria-label="Gönder">' + ICON.send + '</button></form>' +
        '<button class="pkl-ic pkl-eldiven" data-a="eldiven" data-k="eldiven" aria-label="Ringo Eldiveni kullan" hidden><img src="/assets/pk-guc/eldiven.webp" alt=""><em data-k="eldn">0</em></button>' +
        '<button class="pkl-ic pkl-gift" data-a="gift" aria-label="Hediye gönder">🎁</button></footer>' +
      '<div class="pkl-toast" data-k="toast"></div>';
    // arka plan sade: oda görseli kullanılmaz (görüntü ve sohbet öne çıksın)
    document.body.appendChild(root); document.body.classList.add('pkl-open');

    var s = S = {
      o: o, root: root, room: o.room, me: String((o.user && o.user.id) || ''), alive: true,
      match: null, media: {}, people: {}, sfu: false, remaining: 0, wallet: 0, giftSig: '',
      seenGifts: {}, giftsPrimed: false, msgIds: {}, msgPrimed: false,
      pub: { pc: null, session: null, stream: null, send: null, aTx: null, vTx: null, facing: 'user', busy: false, mic: true, matchId: null },
      subs: {}, // side -> {key, pc, stream}
      unlocked: false, timers: [], live: null, lastTap: {}
    };
    function k(name) { return root.querySelector('[data-k="' + name + '"]'); }
    s.k = k;

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]'); if (!b || !root.contains(b)) return;
      var a = b.dataset.a;
      if (a === 'back') { if (o.onClose) o.onClose(); else close(); }
      else if (a === 'leave') leave();
      else if (a === 'gift') openGift();
      else if (a === 'eldiven') eldivenKullan();
      else if (a === 'sound') unlock();
      else if (a === 'join') join(b);
      else if (a === 'cam') toggleCam(b);
      else if (a === 'flip') flip(b);
      else if (a === 'mic') toggleMic();
      else if (a === 'mod') modSheet();
      else if (a === 'report') raporSheet();
    });
    // Sohbet mesajına dokun → şikâyet / engel (isme dokununca profil açılır, o ayrı)
    root.querySelector('[data-k="feed"]').addEventListener('click', function (e) {
      if (e.target.closest('[data-user-profile]')) return;
      var p = e.target.closest('.pkl-msg[data-id]'); if (!p || !p.dataset.u) return;
      mesajSheet(p.dataset.id, p.dataset.u, p.dataset.ad || 'Üye', p.textContent);
    });
    // Engellenenler: listedekilerin mesajı görünmez; biri engellenince satırları hemen kalkar
    s.engelSil = function (id) { root.querySelectorAll('.pkl-msg[data-u="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]').forEach(function (el) { el.remove(); }); };
    s.onEngel = function (e) { if (S === s && e && e.detail) s.engelSil(e.detail.id); };
    window.addEventListener('ringo-engel', s.onEngel);
    if (window.RingoSikayet && RingoSikayet.engelliler) RingoSikayet.engelliler().then(function (L) { if (S === s) Object.keys(L || {}).forEach(s.engelSil); });
    root.addEventListener('pointerdown', unlock, { once: true });
    // Beğeni: görüntüye çift dokun
    root.querySelector('.pkl-split').addEventListener('pointerup', function (e) {
      if (e.target.closest('button')) return;
      var sideEl = e.target.closest('.pkl-side'); if (!sideEl) return;
      var n = sideEl.dataset.side, now = Date.now();
      if (s.lastTap[n] && now - s.lastTap[n] < 320) { s.lastTap[n] = 0; like(n, e, sideEl); } else s.lastTap[n] = now;
    });
    k('form').addEventListener('submit', function (e) { e.preventDefault(); sendMsg(this.elements.body); });

    boot(s);
    return s;
  }
  function side(n) {
    return '<div class="pkl-side" data-side="' + n + '"><video playsinline autoplay muted></video>' +
      '<div class="pkl-ph"></div><div class="pkl-name"><i></i><span></span></div><div class="pkl-tools"></div><div class="pkl-slot"></div></div>';
  }

  async function boot(s) {
    if (!window.RingoHediye) await loadScript('/assets/ringo-hediye.js?v=8');
    if (!window.RingoYuz) await loadScript('/assets/ringo-yuz-hediye.js?v=1');
    if (S !== s) return;
    await refresh(s).catch(function (e) { toast(e.message); });
    await loadMsgs(s).catch(function () {});
    if (S !== s) return;
    try {
      if (window.hatchable && hatchable.events) {
        s.live = hatchable.events.connect();
        var ch = s.live.channel('room:' + s.room.id);
        // Sorgu bütçesi: değişiklikler olayla gelir; beğeni ve hediye skoru olayın içinde, yeniden sorgu yok.
        // Olay rt taşıyorsa ortak durum Cloudflare PK odasına itildi: bağlıysak tekrar sorma
        ch.on('pk-match-updated', function (ev) { var d = ev && ev.data ? ev.data : ev; if (S === s && !(d && d.rt && rtOpen(s))) soon(s, 'live'); });
        ch.on('pk-media-updated', function (ev) { var d = ev && ev.data ? ev.data : ev; if (S === s && !(d && d.rt && rtOpen(s))) soon(s, 'live'); });
        ch.on('pk-like-created', function (ev) { if (S === s) scoreFrom(s, ev && ev.data ? ev.data : ev); });
        ch.on('pk-gift-created', function (ev) { if (S !== s) return; var d = ev && ev.data ? ev.data : ev; showGift(s, d); scoreFrom(s, d); });
        ch.on('pk-guc', function (ev) { if (S !== s) return; gucGoster(s, ev && ev.data ? ev.data : ev); });
        ch.on('message-created', function (ev) { var d = ev && ev.data ? ev.data : ev; if (S === s && !(d && d.rt && rtOpen(s))) soon(s, 'msg'); });
        // izleyiciler bağlıyken Cloudflare odasından gelir
        ch.on('member-joined', function () { if (S === s && !rtOpen(s)) soon(s, 'live'); });
        ch.on('member-left', function () { if (S === s && !rtOpen(s)) soon(s, 'live'); });
        // bağlantı yeniden kurulunca kaçan olayları telafi et
        ch.on('$reset', function () { if (S === s) { refresh(s).catch(function () {}); loadMsgs(s).catch(function () {}); } });
      }
    } catch (e) { console.warn('PK canlı olaylar:', e); }
    // Yedek yoklama: olay kanalı bağlıysa 30 sn'de bir (hafif durum); olay yoksa 3 sn / 6 sn
    // Cloudflare PK odası bağlıyken yedek yoklama yok
    s.timers.push(setInterval(function () { if (S === s && !document.hidden && !rtOpen(s) && Date.now() - (s.lastLive || 0) >= (s.live ? 30000 : 3000) - 200) refresh(s).catch(function () {}); }, 3000));
    s.timers.push(setInterval(function () { if (S === s && !document.hidden && !rtOpen(s) && Date.now() - (s.lastMsgs || 0) >= (s.live ? 30000 : 6000) - 200) loadMsgs(s).catch(function () {}); }, 3000));
    // telefon uyanınca ya da uygulamaya dönünce hemen tazele
    s.onVis = function () {
      if (S !== s) return;
      clearTimeout(s.gizliT);
      // BÜTÇE: arka planda izlenmeyen görüntü için para ödenmesin — 45 sn sonra izleme bırakılır (yarışmacının kendi yayını sürer)
      if (document.hidden) { s.gizliT = setTimeout(function () { if (S === s && document.hidden) { s.gizlide = true; [1, 2].forEach(function (n) { stopSub(s, n); }); } }, GIZLI_BIRAK); return; }
      if (s.gizlide) { s.gizlide = false; syncSubs(s); }
      refresh(s).catch(function () {}); loadMsgs(s).catch(function () {});
    };
    document.addEventListener('visibilitychange', s.onVis);
    s.timers.push(setInterval(function () {
      if (S !== s || !s.match || s.match.status !== 'running' || s.remaining <= 0) return;
      s.remaining--; s.k('timer').textContent = fmt(s.remaining);
      gucSaat(s);
      // süre bitti: sonuç Cloudflare'den gelir; 6 sn içinde gelmezse kendimiz sorarız (herkes aynı anda sormasın)
      if (!s.remaining) { if (!rtOpen(s)) refresh(s).catch(function () {}); else setTimeout(function () { if (S === s && s.match && s.match.status === 'running') refresh(s).catch(function () {}); }, 6000 + Math.floor(Math.random() * 4000)); }
    }, 1000));
  }

  /* ---------------- durum ---------------- */
  // Odadaki herkes aynı anda sormasın: olaydan sonra 0,2–1,4 sn rastgele bekleme, arka arkaya gelen olaylar birleşir
  function soon(s, what) {
    var key = what === 'msg' ? 'tMsg' : 'tLive';
    if (s[key]) return;
    s[key] = setTimeout(function () { s[key] = 0; if (S !== s) return; (what === 'msg' ? loadMsgs(s) : refresh(s)).catch(function () {}); }, 200 + Math.floor(Math.random() * 1200));
  }
  // Beğeni/hediye olayındaki skorla puan çubuğu (sorgusuz)
  function scoreFrom(s, d) {
    var m = s.match; if (!d || !m || (d.match_id && d.match_id !== m.id)) return;
    if (d.challenger_score != null) m.challenger_score = Number(d.challenger_score);
    if (d.opponent_score != null) m.opponent_score = Number(d.opponent_score);
    var s1 = Number(m.challenger_score) || 0, s2 = Number(m.opponent_score) || 0, t = s1 + s2, b1 = s.k('s1'), b2 = s.k('s2');
    b1.textContent = num(s1); b2.textContent = num(s2);
    b1.style.flexBasis = (t ? Math.max(12, Math.min(88, s1 / t * 100)) : 50) + '%';
    b2.style.flexBasis = (t ? Math.max(12, Math.min(88, s2 / t * 100)) : 50) + '%';
    gucSaat(s);
  }
  async function refresh(s, full) {
    if (s.refreshing) return s.refreshing;
    s.lastLive = Date.now();
    // Hafif durum; ilk açılışta, istenince ya da tanımadığımız biri görünce tam durum (katalog, cüzdan, kişi kartları)
    var lite = !full && s.fullOnce && !s.needFull;
    var wantRt = !rtOpen(s) && !s.rtConnecting && !s.rtOff;
    s.refreshing = api('/api/pk/match?room_id=' + encodeURIComponent(s.room.id) + (lite ? '&lite=1' : '') + (wantRt ? '&rt=1' : '')).then(function (d) {
      if (S !== s) return d;
      if (!d.lite) { s.fullOnce = true; s.needFull = false; }
      if (rtOpen(s) && s.rtViewers) { d.viewers = s.rtViewers; d.viewer_count = s.rtViewerN; } // izleyiciler odadan
      s.lastD = d;
      render(s, d);
      if (wantRt) { if (d.rt && d.rt.url) rtConnect(s, d.rt); else s.rtOff = true; }
      if (d.giris && window.RingoGiris) window.RingoGiris.oynat(d.giris); // kendi giriş aracım
      var ids = (d.viewers || []).concat(d.match ? [d.match.challenger_id, d.match.opponent_id] : []).filter(Boolean);
      if (ids.some(function (id) { return !s.people[id]; })) s.needFull = true;
      return d;
    });
    try { return await s.refreshing; } finally { s.refreshing = null; }
  }
  /* ---------------- Cloudflare PK odası ("pk:<oda>") ----------------
     Maç/yayın durumu, izleyiciler ve sohbet buradan gelir; bağlıyken Hatchable'a yoklama yok. */
  function rtOpen(s) { return !!(s && s.rt && s.rt.readyState === 1); }
  function rtConnect(s, t) {
    if (S !== s || rtOpen(s) || s.rtConnecting) return;
    s.rtConnecting = true;
    var w; try { w = new WebSocket(t.url); } catch (_) { s.rtConnecting = false; return rtRetry(s); }
    s.rt = w;
    w.onopen = function () {
      s.rtConnecting = false; s.rtTries = 0;
      if (s.rtWas) { refresh(s).catch(function () {}); loadMsgs(s).catch(function () {}); } s.rtWas = true; // yeniden bağlandı
      clearInterval(s.rtPing); s.rtPing = setInterval(function () { try { if (s.rt === w && w.readyState === 1) w.send('{"t":"ping"}'); } catch (_) {} }, 30000);
    };
    w.onmessage = function (e) {
      if (S !== s || s.rt !== w) return;
      var m; try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.t === 'viewers') {
        (m.list || []).forEach(function (x) { if (x && x.id && !s.people[x.id]) s.people[x.id] = { name: x.name, avatar_url: x.avatar_url }; });
        var mm = s.match, players = mm ? [mm.challenger_id, mm.opponent_id] : [];
        s.rtViewers = (m.list || []).map(function (x) { return x.id; }).filter(function (id) { return players.indexOf(id) < 0; }).slice(0, 30);
        s.rtViewerN = Math.max(0, Number(m.n || 0));
        if (s.lastD) rtRender(s, {});
      } else if (m.t === 'state' && m.pub) {
        if (s.pubV && m.pub.v < s.pubV) return; s.pubV = m.pub.v; s.lastLive = Date.now();
        rtRender(s, { match: m.pub.match || null, media: m.pub.media || {}, people: m.pub.people || {} });
      } else if (m.t === 'msg' && m.msg) {
        var msg = m.msg;
        if (msg.message_type === 'giris') { // giriş aracı efekti: sohbete yazılmaz
          if (!s.msgIds[msg.id]) { s.msgIds[msg.id] = 1; if (msg.user_id !== s.me && msg.giris && window.RingoGiris) window.RingoGiris.oynat(msg.giris); }
          return;
        }
        s.lastMsgs = Date.now();
        var cut = Math.max(s.cutoff > 0 ? s.cutoff : 0, Date.now() - CHAT_IDLE_MS), tm = Date.parse(msg.created_at);
        if (!s.msgPrimed || s.msgIds[msg.id] || (isFinite(tm) && tm < cut - 2000)) return;
        s.msgIds[msg.id] = 1;
        var mine = msg.user_id === s.me;
        addLine(s, mine ? 'me' : '', mine ? 'Sen' : (msg.name || 'Üye'), msg.body, mine ? null : msg.user_id, msg.id);
      }
    };
    w.onclose = function () { if (s.rt !== w) return; s.rt = null; s.rtConnecting = false; clearInterval(s.rtPing); if (S === s) rtRetry(s); };
    w.onerror = function () {};
  }
  function rtRetry(s) {
    var wait = [2000, 5000, 15000, 30000][Math.min(s.rtTries || 0, 3)] + Math.random() * 2000; s.rtTries = (s.rtTries || 0) + 1;
    setTimeout(function () { if (S === s && !rtOpen(s)) refresh(s).catch(function () {}); }, wait);
  }
  // Son durumun üstüne değişeni koyup yeniden çiz (kalan süre maçın bitiş anından hesaplanır)
  function rtRender(s, part) {
    var d = Object.assign({}, s.lastD || {}, part);
    if (s.rtViewers) { d.viewers = s.rtViewers; d.viewer_count = s.rtViewerN; }
    var mm = d.match;
    d.remaining_seconds = mm && mm.status === 'running' && mm.ends_at ? Math.max(0, Math.ceil((Date.parse(mm.ends_at) - Date.now()) / 1000)) : 0;
    s.lastD = Object.assign({}, d, { people: {} });
    render(s, d);
  }
  function isPlayer(s, m) { m = m || s.match; return !!(m && (m.challenger_id === s.me || m.opponent_id === s.me)); }
  function sideUser(s, n) { var m = s.match; return m ? (n == 1 ? m.challenger_id : m.opponent_id) || null : null; }
  function person(s, id) { return (id && s.people[id]) || {}; }
  function nameOf(s, id) { return id === s.me ? 'Sen' : (person(s, id).name || 'Yarışmacı'); }

  function render(s, d) {
    var prev = s.match;
    s.match = d.match || null; s.media = d.media || {}; s.sfu = !!d.sfu_configured;
    s.remaining = Number(d.remaining_seconds) || 0;
    Object.assign(s.people, d.people || {});
    var m = s.match, running = !!(m && m.status === 'running');
    // Sohbet maça bağlı: maç sürerken o maçın başından beri, maç bitince bitişten sonrası görünür.
    var cut = chatCutoff(m);
    if (cut !== s.cutoff) { var first = s.cutoff === undefined; s.cutoff = cut; if (!first) resetChat(s); }
    if (prev && m && prev.id === m.id && prev.status !== 'running' && running) toast('PK başladı! Beğeni için görüntüye çift dokun.');
    // Düello açılışı: yarışmacılar karşı karşıya, 3-2-1, ortaya şimşek, VS (maç başına bir kez; ilk 6 sn'de açanlara da)
    if (running && s.introMac !== m.id && ((prev && prev.id === m.id && prev.status !== 'running') || (m.started_at && Date.now() - Date.parse(m.started_at) < 6000))) duelloAc(s, m);
    if (typeof d.is_staff === 'boolean') s.isStaff = d.is_staff;
    var modBtn = s.k('modbtn') || s.root.querySelector('[data-a="mod"]'); if (modBtn) modBtn.hidden = !(s.isStaff && m && (m.status === 'running' || m.status === 'waiting'));
    if (prev && m && prev.id === m.id && prev.status !== 'cancelled' && m.status === 'cancelled') toast('PK yönetim tarafından durduruldu');
    if (prev && m && prev.id === m.id && prev.status === 'running' && m.status === 'completed') toast(m.winner_user_id ? (m.winner_user_id === s.me ? 'Kazandın! 🏆' : nameOf(s, m.winner_user_id) + ' kazandı') : 'Berabere bitti');

    // puan çubuğu
    var s1 = m ? Number(m.challenger_score) || 0 : 0, s2 = m ? Number(m.opponent_score) || 0 : 0, t = s1 + s2;
    var b1 = s.k('s1'), b2 = s.k('s2');
    b1.textContent = num(s1); b2.textContent = num(s2);
    b1.style.flexBasis = (t ? Math.max(12, Math.min(88, s1 / t * 100)) : 50) + '%';
    b2.style.flexBasis = (t ? Math.max(12, Math.min(88, s2 / t * 100)) : 50) + '%';
    s.k('timer').textContent = running ? fmt(s.remaining) : m && m.status === 'waiting' ? 'BEKLİYOR' : m && m.status === 'completed' ? 'BİTTİ' : m && m.status === 'cancelled' ? 'DURDU' : '03:00';

    // izleyiciler
    s.k('vc').textContent = num(d.viewer_count || 0);
    var vids = (d.viewers || []).slice(0, 4), vk = vids.join(',');
    var vbox = s.k('viewers');
    if (vbox.dataset.key !== vk) {
      vbox.dataset.key = vk;
      vbox.innerHTML = vids.map(function (id) { var p = person(s, id); return p.avatar_url ? '<img src="' + esc(p.avatar_url) + '" alt="" data-user-profile="' + esc(id) + '">' : '<span data-user-profile="' + esc(id) + '">' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</span>'; }).join('');
    }

    [1, 2].forEach(function (n) { renderSide(s, n); });

    // hediye kataloğu, bakiye, kaçırılan hediyeler
    if (typeof d.wallet_balance === 'number') s.wallet = d.wallet_balance;
    if (d.gift_rights) s.haklar = d.gift_rights; // ücretsiz Gül hakkı (şampiyon ödülü)
    if (d.pk_guc) s.eldiven = Number(d.pk_guc.eldiven) || 0; // Ringo Eldiveni (PK ödülü)
    gucSaat(s);
    if (d.gifts && window.RingoHediye) { var sig = JSON.stringify(d.gifts); if (sig !== s.giftSig) { s.giftSig = sig; RingoHediye.katalog(d.gifts); } }
    if (Array.isArray(d.gift_events)) {
      if (!s.giftsPrimed) { d.gift_events.forEach(function (g) { s.seenGifts[g.id] = 1; }); s.giftsPrimed = true; }
      else d.gift_events.slice().reverse().forEach(function (g) { showGift(s, { id: g.id, gift_code: g.code, gift_name: g.name, recipient_user_id: g.recipient_user_id, sender_user_id: g.sender_user_id }); });
    }

    // yayın: maç bitti / yarışmacı değilim → kendi yayınımı kapat
    if ((s.pub.pc || s.pub.send) && (!running || !isPlayer(s) || s.pub.matchId !== (m && m.id))) stopPub(s, true);
    syncSubs(s);
  }

  function renderSide(s, n) {
    var el = s.root.querySelector('.pkl-side[data-side="' + n + '"]');
    var m = s.match, uid = sideUser(s, n), p = person(s, uid), running = !!(m && m.status === 'running');
    var mine = uid && uid === s.me;
    // isim
    var nm = el.querySelector('.pkl-name span');
    nm.innerHTML = uid ? esc(nameOf(s, uid)) : (n == 1 ? 'Yarışmacı 1' : 'Yarışmacı 2');
    nm.parentNode.toggleAttribute('data-user-profile', false);
    if (uid && !mine) nm.parentNode.setAttribute('data-user-profile', uid);
    // kamera kapalıyken fotoğraf
    var ph = el.querySelector('.pkl-ph'), phKey = (uid || '') + '|' + (p.avatar_url || '') + '|' + (m ? m.status : '');
    if (ph.dataset.key !== phKey) {
      ph.dataset.key = phKey;
      var av = uid ? (p.avatar_url ? '<img class="av" src="' + esc(p.avatar_url) + '" alt="">' : '<div class="av">' + esc((p.name || (mine ? 'S' : '?')).slice(0, 1).toUpperCase()) + '</div>') : '<div class="av">?</div>';
      var hint = !uid ? (n == 1 ? 'Yarışmacı bekleniyor' : 'Rakip bekleniyor') : running ? (mine ? 'Kameran kapalı' : 'Kamera kapalı') : '';
      ph.innerHTML = av + (hint ? '<small>' + esc(hint) + '</small>' : '');
    }
    // canlı mı
    var md = uid ? s.media[uid] : null;
    var showLive = mine ? !!s.pub.send : !!(md && md.camera_on && s.subs[n] && s.subs[n].hasVideo);
    el.classList.toggle('live', showLive);
    // araçlar (yalnız kendi tarafımda, maç sürerken)
    var tools = el.querySelector('.pkl-tools'), tk = mine && running ? ((s.pub.pc || s.pub.send) ? 'on' : 'off') + (s.pub.mic ? 'm' : '') + (s.pub.busy ? 'b' : '') : '';
    if (tools.dataset.key !== tk) {
      tools.dataset.key = tk;
      tools.innerHTML = !tk ? '' : (s.pub.pc || s.pub.send)
        ? '<button class="pkl-ic on" data-a="cam" aria-label="Kamerayı kapat">' + ICON.cam + '</button><button class="pkl-ic" data-a="flip" aria-label="Kamerayı çevir">' + ICON.flip + '</button><button class="pkl-ic' + (s.pub.mic ? ' on' : '') + '" data-a="mic" aria-label="Mikrofon">' + (s.pub.mic ? ICON.mic : ICON.micOff) + '</button>'
        : '<button class="pkl-ic" data-a="cam" aria-label="Kamerayı aç"' + (s.pub.busy ? ' disabled' : '') + '>' + ICON.cam + '</button>';
    }
    // katıl düğmesi / sonuç etiketi
    var slot = el.querySelector('.pkl-slot'), html = '';
    if (m && m.status === 'completed') {
      var win = m.winner_user_id;
      html = uid ? '<span class="pkl-tag ' + (win ? (win === uid ? 'win' : 'lose') : '') + '">' + (win ? (win === uid ? 'KAZANDI' : 'KAYBETTİ') : 'BERABERE') + '</span>' : '';
      if (n == 2) html += '<button class="pkl-join" data-a="join">Yeni PK başlat</button>';
    } else if (m && m.status === 'cancelled') {
      html = n == 1 ? '<span class="pkl-tag dur">DURDURULDU</span>' : '<button class="pkl-join" data-a="join">Yeni PK başlat</button>';
    } else if (!m && n == 1) html = '<button class="pkl-join" data-a="join">PK başlat</button>';
    else if (m && m.status === 'waiting' && n == 2 && m.challenger_id !== s.me) html = '<button class="pkl-join" data-a="join">Rakip ol</button>';
    if (slot.dataset.html !== html) { slot.dataset.html = html; slot.innerHTML = html; }
  }

  /* ---------------- izleme (SFU) ---------------- */
  var mediaBusy = Promise.resolve();
  function media(s, body) { body.room_id = s.room.id; body.match_id = s.match && s.match.id; return api('/api/pk/media', { method: 'POST', body: body }); }
  function syncSubs(s) {
    if (s.gizlide) return; // arka planda bırakıldı; dönünce onVis yeniden kurar
    var m = s.match, running = !!(m && m.status === 'running');
    [1, 2].forEach(function (n) {
      var uid = sideUser(s, n), md = uid && uid !== s.me && running ? s.media[uid] : null;
      var key = md && s.sfu && (md.tracks || []).length ? m.id + '|' + md.session_id + '|' + md.tracks.map(function (t) { return t.trackName; }).join(',') : '';
      var cur = s.subs[n];
      if ((cur ? cur.key : '') === key) { if (cur) setMicIcon(s, n, md); return; }
      mediaBusy = mediaBusy.then(function () { if (S !== s) return; stopSub(s, n); if (key) return startSub(s, n, key, md); })
        .catch(function (e) { if (s.subs[n]) s.subs[n].key = ''; console.warn('[PK izleme]', e); });
    });
  }
  function setMicIcon() {}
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
  function stopSub(s, n) {
    var c = s.subs[n]; if (!c) return;
    try { if (c.bekci) c.bekci(); } catch (_) {}
    try { if (c.gb) c.gb(); } catch (_) {}
    try { c.pc.close(); } catch (_) {}
    delete s.subs[n];
    var v = s.root.querySelector('.pkl-side[data-side="' + n + '"] video'); if (v && !(sideUser(s, n) === s.me)) v.srcObject = null;
    renderSide(s, n);
  }
  async function startSub(s, n, key, md) {
    var pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
    var c = s.subs[n] = { key: key, pc: pc, stream: new MediaStream(), hasVideo: false };
    var v = s.root.querySelector('.pkl-side[data-side="' + n + '"] video');
    v.classList.remove('mirror');
    if (s.match && sideUser(s, n)) c.gb = gbIzle(v, { tur: 'pk', id: s.match.id, kisi: sideUser(s, n) }); // izleyici tarafı: uygunsuzsa bulanık + bildirim
    pc.ontrack = function (ev) {
      if (s.subs[n] !== c) return;
      c.stream.getTracks().filter(function (t) { return t.kind === ev.track.kind; }).forEach(function (t) { c.stream.removeTrack(t); });
      c.stream.addTrack(ev.track);
      if (ev.track.kind === 'video') c.hasVideo = true;
      v.srcObject = c.stream; v.muted = !s.unlocked; v.play().catch(function () {});
      if (!s.unlocked) s.root.classList.add('needs-sound');
      renderSide(s, n);
    };
    // Kopma/donma: izleme bağlantısı baştan kurulur (anahtar boşaltılır, eşitleme yeniden çeker)
    c.bekci = rtcBekci(pc, { gelen: true, baglandi: subBek.sifirla, kurtar: function () {
      if (s.subs[n] !== c || S !== s) return;
      c.key = '';
      setTimeout(function () { if (S === s) syncSubs(s); }, subBek.sonraki());
    } });
    var ss = await media(s, { op: 'session', kind: 'sub' });
    if (s.subs[n] !== c) return;
    var r = await media(s, { op: 'pull', session_id: ss.session_id, tracks: md.tracks.map(function (t) { return { session_id: md.session_id, trackName: t.trackName }; }) });
    if (!r.offer || s.subs[n] !== c) return;
    await pc.setRemoteDescription(r.offer);
    await pc.setLocalDescription(await pc.createAnswer());
    await media(s, { op: 'renegotiate', kind: 'sub', session_id: ss.session_id, answer: pc.localDescription });
  }
  function unlock() {
    var s = S; if (!s || s.unlocked) return;
    s.unlocked = true; s.root.classList.remove('needs-sound');
    [1, 2].forEach(function (n) { var c = s.subs[n]; if (!c) return; var v = s.root.querySelector('.pkl-side[data-side="' + n + '"] video'); v.muted = false; v.play().catch(function () {}); });
  }

  /* ---------------- yayın (yarışmacı) ---------------- */
  function mySide(s) { var m = s.match; return m ? (m.challenger_id === s.me ? 1 : m.opponent_id === s.me ? 2 : 0) : 0; }
  async function getMedia(facing) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: VIDEO(facing) }); }
    catch (e) {
      if (e && ['OverconstrainedError', 'TypeError'].includes(e.name)) return navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: facing } });
      var msg = { NotAllowedError: 'Kamera izni verilmedi. Tarayıcı ayarlarından izin ver.', SecurityError: 'Kamera izni verilmedi.', NotFoundError: 'Kamera bulunamadı.', NotReadableError: 'Kamera başka bir uygulamada kullanılıyor.' }[e && e.name];
      throw new Error(msg || (e && e.message) || 'Kamera açılamadı.');
    }
  }
  async function startPub(s) {
    var m = s.match, n = mySide(s);
    if (!m || m.status !== 'running' || !n) throw new Error('Kamera yalnızca maç sırasında yarışmacılara açıktır.');
    if (!s.sfu) throw new Error('Canlı yayın sunucusu henüz ayarlanmadı.');
    if (!navigator.mediaDevices || !window.RTCPeerConnection) throw new Error('Bu cihaz canlı görüntüyü desteklemiyor.');
    var p = s.pub; if (p.pc || p.send || p.busy) return; // (send varsa yeniden bağlanıyor)
    p.busy = true; renderSide(s, n);
    var stream = null, pc = null;
    try {
      stream = await getMedia(p.facing);
      if (S !== s) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var send = stream;
      if (window.RingoYuz) { try { send = await RingoYuz.sar(stream); } catch (e) { send = stream; } }
      var a = send.getAudioTracks()[0] || stream.getAudioTracks()[0], v = send.getVideoTracks()[0];
      pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      var aTx = a ? pc.addTransceiver(a, { direction: 'sendonly', streams: [send] }) : null;
      var vk = scVideo(pc, v, [send]), vTx = vk.tx;

      var ss = await media(s, { op: 'session', kind: 'pub' });
      await pc.setLocalDescription(await pc.createOffer());
      var tracks = [{ mid: vTx.mid, kind: 'video', sc: vk.sc }]; if (aTx) tracks.unshift({ mid: aTx.mid, kind: 'audio' });
      var r = await media(s, { op: 'publish', session_id: ss.session_id, offer: pc.localDescription, tracks: tracks });
      if (r.answer) await pc.setRemoteDescription(r.answer);
      if (S !== s) { pc.close(); stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      Object.assign(p, { pc: pc, session: ss.session_id, stream: stream, send: send, aTx: aTx, vTx: vTx, mic: true, matchId: m.id });
      p.bekci = rtcBekci(pc, { gelen: false, baglandi: pubBek.sifirla, kurtar: function () { yayinYenile(s); } });
      var vid = s.root.querySelector('.pkl-side[data-side="' + n + '"] video');
      vid.srcObject = new MediaStream([v]); vid.muted = true; vid.classList.toggle('mirror', p.facing === 'user'); vid.play().catch(function () {});
      p.gb = gbIzle(vid, { tur: 'pk', id: m.id, kendi: true }); // kendi kameram: uygunsuzsa 20 sn kapanır
    } catch (e) {
      try { if (pc) pc.close(); } catch (_) {}
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (window.RingoYuz) try { RingoYuz.durdur(); } catch (_) {}
      throw e;
    } finally { p.busy = false; renderSide(s, n); }
  }
  // Yayın bağlantısı koptu/dondu: kamera ve mikrofon AÇIK kalır, yalnız bağlantı yeniden kurulur (izleyiciler yeni izi çeker)
  function yayinYenile(s) {
    var p = s.pub; if (S !== s || !p.pc || !p.send) return;
    try { if (p.bekci) p.bekci(); } catch (_) {}
    try { p.pc.close(); } catch (_) {}
    p.pc = null; p.bekci = null;
    toast('Bağlantı zayıfladı; yeniden bağlanılıyor…');
    setTimeout(function () { yayinKur(s); }, pubBek.sonraki());
  }
  async function yayinKur(s) {
    var p = s.pub, m = s.match;
    if (S !== s || p.pc || p.busy || !p.send) return;
    if (!m || m.status !== 'running' || !mySide(s) || m.id !== p.matchId) { stopPub(s); return; }
    p.busy = true;
    var pc = null;
    try {
      var a = p.send.getAudioTracks()[0], v = p.send.getVideoTracks()[0];
      if (!v || v.readyState !== 'live') throw new Error('Kamera kapanmış.');
      pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      var aTx = a ? pc.addTransceiver(a, { direction: 'sendonly', streams: [p.send] }) : null;
      var vk = scVideo(pc, v, [p.send]), vTx = vk.tx;
      var ss = await media(s, { op: 'session', kind: 'pub' });
      await pc.setLocalDescription(await pc.createOffer());
      var tracks = [{ mid: vTx.mid, kind: 'video', sc: vk.sc }]; if (aTx) tracks.unshift({ mid: aTx.mid, kind: 'audio' });
      var r = await media(s, { op: 'publish', session_id: ss.session_id, offer: pc.localDescription, tracks: tracks });
      if (r.answer) await pc.setRemoteDescription(r.answer);
      if (S !== s || !p.send) { pc.close(); return; }
      Object.assign(p, { pc: pc, session: ss.session_id, aTx: aTx, vTx: vTx });
      p.bekci = rtcBekci(pc, { gelen: false, baglandi: pubBek.sifirla, kurtar: function () { yayinYenile(s); } });
      if (a) a.enabled = p.mic !== false;
    } catch (e) {
      try { if (pc) pc.close(); } catch (_) {}
      if (S === s && p.send && !p.pc) {
        if (e && e.message === 'Kamera kapanmış.') { toast('Görüntü bağlantısı koptu; kamerayı yeniden aç.'); stopPub(s); }
        else setTimeout(function () { yayinKur(s); }, pubBek.sonraki()); // ağ yoksa beklemeyle tekrar
      }
    } finally { p.busy = false; }
  }
  function stopPub(s, silent) {
    var p = s.pub, had = !!(p.pc || p.send), matchId = p.matchId;
    try { if (p.bekci) p.bekci(); } catch (_) {}
    try { if (p.gb) p.gb(); } catch (_) {}
    try { if (p.pc) p.pc.close(); } catch (_) {}
    if (p.stream) p.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
    if (window.RingoYuz) try { RingoYuz.durdur(); } catch (_) {}
    Object.assign(p, { pc: null, session: null, stream: null, send: null, aTx: null, vTx: null, matchId: null, bekci: null, gb: null });
    var n = mySide(s);
    if (n) { var vid = s.root.querySelector('.pkl-side[data-side="' + n + '"] video'); if (vid) vid.srcObject = null; renderSide(s, n); }
    if (had && matchId && s.match && s.match.id === matchId) api('/api/pk/media', { method: 'POST', body: { op: 'stop', room_id: s.room.id, match_id: matchId } }).catch(function () {});
  }
  async function toggleCam() {
    var s = S; if (!s) return;
    if (s.pub.pc || s.pub.send) { stopPub(s); return; }
    try { await startPub(s); } catch (e) { toast(e.message); }
  }
  async function flip() {
    var s = S; if (!s || !(s.pub.pc || s.pub.send)) return;
    s.pub.facing = s.pub.facing === 'user' ? 'environment' : 'user';
    stopPub(s);
    try { await startPub(s); } catch (e) { toast(e.message); }
  }
  function toggleMic() {
    var s = S; if (!s || !s.pub.stream) return;
    s.pub.mic = !s.pub.mic;
    s.pub.stream.getAudioTracks().forEach(function (t) { t.enabled = s.pub.mic; });
    if (s.pub.send && s.pub.send !== s.pub.stream) s.pub.send.getAudioTracks().forEach(function (t) { t.enabled = s.pub.mic; });
    renderSide(s, mySide(s));
    media(s, { op: 'state', camera_on: true, mic_on: s.pub.mic }).catch(function () {});
  }

  /* ---------------- maç, beğeni, hediye ---------------- */
  async function join(btn) {
    var s = S; if (!s) return;
    btn.disabled = true;
    try { var d = await api('/api/pk/match', { method: 'POST', body: { room_id: s.room.id, action: 'join' } }); render(s, d); toast(d.role === 'challenger' && d.match && d.match.status === 'waiting' ? 'Rakip bekleniyor…' : d.role === 'opponent' ? 'PK başladı!' : ''); }
    catch (e) { toast(e.message); btn.disabled = false; }
  }
  async function like(n, e, sideEl) {
    var s = S, m = s && s.match; if (!m || m.status !== 'running') return;
    var uid = sideUser(s, n); if (!uid || uid === s.me) return;
    var r = sideEl.getBoundingClientRect(), h = document.createElement('span');
    h.className = 'pkl-heart'; h.textContent = '💜'; h.style.left = (e.clientX - r.left) + 'px'; h.style.top = (e.clientY - r.top) + 'px';
    sideEl.appendChild(h); setTimeout(function () { h.remove(); }, 950);
    try { var lr = await api('/api/pk/likes', { method: 'POST', body: { room_id: s.room.id, match_id: m.id, recipient_user_id: uid } }); if (lr && lr.like) scoreFrom(s, lr.like); }
    catch (err) { if (err.status !== 429) toast(err.message); }
  }
  function contestant(s, id) { var m = s.match; if (!m || !id) return ''; return id === s.me ? 'Sana' : nameOf(s, id); }
  function showGift(s, d) {
    if (!d || !d.id || s.seenGifts[d.id]) return;
    s.seenGifts[d.id] = 1;
    var from = d.sender_user_id === s.me ? 'Sen' : (d.sender_name || person(s, d.sender_user_id).name || 'Bir izleyici');
    var h = window.RingoHediye ? RingoHediye.hediye(d.gift_code) : null;
    addLine(s, 'gift', from, '→ ' + contestant(s, d.recipient_user_id) + ' · ' + (d.gift_name || (h && h.ad) || 'hediye') + ' 🎁');
    // PK güçlendirmeleri (sunucu hesaplar; burada yalnız gösterim)
    var taraf = s.match ? (d.recipient_user_id === s.match.challenger_id ? 1 : d.recipient_user_id === s.match.opponent_id ? 2 : 0) : 0;
    if (Number(d.carpan) > 1 && taraf) carpanUc(s, taraf, '×' + String(d.carpan).replace('.', ','));
    if (d.ilk_destekci) toast('⭐ İlk Destekçi: ' + from);
    // (Sis gücü 2026-11-30'da kaldırıldı)
    if (!window.RingoHediye) return;
    RingoHediye.oynat(d.gift_code, { kimden: from, kime: contestant(s, d.recipient_user_id) });
    if (h && h.yuz && d.recipient_user_id === s.me && (s.pub.pc || s.pub.send) && window.RingoYuz) RingoYuz.tak(h.dosya, 30);
  }
  /* ---------------- PK güçlendirmeleri: son 30 sn ×2, eldiven ---------------- */
  // Saatte bir çağrılır: ×2 bandı, eldivenli skor, eldiven düğmesi
  function gucSaat(s) {
    if (!s || !s.root) return;
    var m = s.match, running = !!(m && m.status === 'running'), now = Date.now();
    var sonDk = running && s.remaining > 0 && s.remaining <= 30;
    var x2 = s.k('x2'); if (x2) x2.hidden = !sonDk;
    // Son 30 saniyeye girilince ortada büyük şimşek (maç başına bir kez; ortasında açanlara da gösterilir)
    if (sonDk && s.simsekMac !== m.id) {
      s.simsekMac = m.id;
      var sm = document.createElement('div'); sm.className = 'pkl-simsek';
      sm.innerHTML = '<i>⚡</i><b>×2</b><small>SON 30 SANİYE · HEDİYELER ×2</small>';
      s.root.appendChild(sm); setTimeout(function () { sm.remove(); }, 2700);
      if (window.RingoHediye && RingoHediye.oynatOzel) RingoHediye.oynatOzel({ anahtar: 'pk-simsek', url: 'https://medya.ringolounge.com/site/assets/hediyeler/simsek-efekt.mp4', ses: 'https://medya.ringolounge.com/site/assets/hediyeler/ses/simsek.mp3' });
      try { navigator.vibrate && navigator.vibrate([40, 60, 40]); } catch (_) {}
    }
    [1, 2].forEach(function (n) {
      var b = s.k('s' + n); if (!b) return;
      b.classList.toggle('eldivenli', !!(running && s.eldivenT && s.eldivenT[n] > now));
    });
    var e = s.k('eldiven'); if (e) { e.hidden = !(running && (s.eldiven || 0) > 0); var c = s.k('eldn'); if (c) c.textContent = String(s.eldiven || 0); }
  }
  function duelloAc(s, m) {
    s.introMac = m.id;
    var kart = function (id, yon) {
      var p = person(s, id), ad = esc(nameOf(s, id));
      var foto = p.avatar_url ? '<img src="' + esc(p.avatar_url) + '" alt="">' : '<span>' + esc(((p.name || '?') + '').slice(0, 1).toUpperCase()) + '</span>';
      return '<div class="pkl-vs-kisi ' + yon + '">' + foto + '<b>' + ad + '</b></div>';
    };
    var w = document.createElement('div'); w.className = 'pkl-vs';
    w.innerHTML = kart(m.challenger_id, 'sol') + '<div class="pkl-vs-orta"><i data-n>3</i></div>' + kart(m.opponent_id, 'sag');
    s.root.appendChild(w);
    var n = w.querySelector('[data-n]'), sayi = 3;
    var t = setInterval(function () {
      sayi--;
      if (sayi > 0) { n.textContent = String(sayi); n.style.animation = 'none'; void n.offsetWidth; n.style.animation = ''; return; }
      clearInterval(t);
      n.textContent = 'VS'; n.className = 'vs';
      w.classList.add('carp');
      if (window.RingoHediye && RingoHediye.oynatOzel) RingoHediye.oynatOzel({ anahtar: 'pk-vs', url: '/assets/pk-guc/simsek-vs-efekt.mp4', ses: '/assets/pk-guc/simsek-vs.mp3', oncelik: 1e9 });
      try { navigator.vibrate && navigator.vibrate([60, 40, 120]); } catch (_) {}
      setTimeout(function () { w.classList.add('bitti'); setTimeout(function () { w.remove(); }, 600); }, 2600);
    }, 700);
  }
  function carpanUc(s, taraf, metin) {
    var el = document.createElement('div'); el.className = 'pkl-carpan'; el.textContent = metin;
    el.style[taraf === 1 ? 'left' : 'right'] = '18%'; s.root.appendChild(el);
    setTimeout(function () { el.remove(); }, 1300);
  }
  function gucGoster(s, d) {
    if (!d || d.tur !== 'eldiven' || !s.match || (d.match_id && d.match_id !== s.match.id)) return;
    s.eldivenT = s.eldivenT || {};
    if (s.eldivenT[d.taraf] > Date.now() + 15000) return; // aynı eldiven (kendi cevabım + olay) iki kez gösterilmesin s.eldivenT[d.taraf] = Date.now() + (Number(d.sn) || 20) * 1000; gucSaat(s);
    setTimeout(function () { if (S === s) gucSaat(s); }, (Number(d.sn) || 20) * 1000 + 100);
    var from = d.sender_user_id === s.me ? 'Sen' : (d.sender_name || 'Bir izleyici');
    addLine(s, 'gift', from, '🥊 Ringo Eldiveni → ' + contestant(s, d.recipient_user_id) + ' · 20 sn hediyeler ×1,5');
    toast('🥊 ' + contestant(s, d.recipient_user_id) + ' için eldiven! 20 sn hediyeler ×1,5');
    if (window.RingoHediye && RingoHediye.oynatOzel) RingoHediye.oynatOzel({ anahtar: 'pk-eldiven', url: '/assets/pk-guc/eldiven-efekt.mp4', ses: '/assets/pk-guc/eldiven.mp3' });
  }
  // İki yarışmacı da seçilebiliyorsa küçük seçim kartı (WebView'de prompt kullanılmaz)
  function eldivenSec(s, ids) {
    return new Promise(function (ok) {
      var w = document.createElement('div');
      w.style.cssText = 'position:fixed;inset:0;z-index:2147482500;background:rgba(7,4,12,.55);display:flex;align-items:flex-end;justify-content:center';
      w.innerHTML = '<div style="width:100%;max-width:520px;background:#fff;border-radius:22px 22px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom));font-family:-apple-system,Segoe UI,sans-serif;color:#1d1230">' +
        '<b style="display:block;font-size:17px;margin-bottom:4px">🥊 Ringo Eldiveni</b><small style="color:#6b5b84">Seçtiğin yarışmacıya 20 saniye boyunca gelen hediyeler ×1,5 puan sayar.</small>' +
        ids.map(function (id) { return '<button data-id="' + esc(id) + '" style="display:block;width:100%;margin-top:10px;height:48px;border:0;border-radius:14px;font:800 16px sans-serif;color:#fff;background:linear-gradient(90deg,#ff2bd6,#9b2bff)">' + esc(nameOf(s, id)) + '</button>'; }).join('') +
        '<button data-id="" style="display:block;width:100%;margin-top:10px;height:44px;border:1.5px solid #e6dcf5;border-radius:14px;background:#faf7ff;color:#6b5b84;font:700 15px sans-serif">Vazgeç</button></div>';
      w.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b && e.target !== w) return; w.remove(); ok(b ? b.getAttribute('data-id') : ''); });
      document.body.appendChild(w);
    });
  }
  async function eldivenKullan() {
    var s = S; if (!s || !s.match || s.match.status !== 'running') return;
    var m = s.match, hedefler = [m.challenger_id, m.opponent_id].filter(function (id) { return id && id !== s.me; });
    if (!hedefler.length) return toast('Eldiveni kendine kullanamazsın');
    var hedef = hedefler.length > 1 ? await eldivenSec(s, hedefler) : hedefler[0];
    if (!hedef || S !== s || !s.match || s.match.id !== m.id) return;
    try {
      var r = await api('/api/pk/guc', { method: 'POST', body: { room_id: s.room.id, match_id: m.id, recipient_user_id: hedef } });
      s.eldiven = Number(r.kalan) || 0; gucGoster(s, r);
    } catch (e) { toast(e.message || 'Eldiven kullanılamadı'); }
  }
  function openGift() {
    var s = S; if (!s) return;
    if (!window.RingoHediye) { toast('Hediyeler yükleniyor…'); return; }
    var m = s.match, active = !!(m && (m.status === 'waiting' || m.status === 'running')), targets = [];
    if (active && m.challenger_id && m.challenger_id !== s.me) targets.push({ id: m.challenger_id, ad: nameOf(s, m.challenger_id) });
    if (active && m.opponent_id && m.opponent_id !== s.me) targets.push({ id: m.opponent_id, ad: nameOf(s, m.opponent_id) });
    var uyari = !active ? 'Hediyeler PK maçı başlayınca gönderilebilir' : !targets.length ? 'Kendine hediye gönderemezsin' : '';
    RingoHediye.panelAc({ bakiye: s.wallet || 0, haklar: s.haklar || {}, hedefler: targets, uyari: uyari, gonder: async function (h, target) {
      if (S !== s || !s.match) throw new Error('PK maçı değişti.');
      var r;
      try { r = await api('/api/pk/gifts', { method: 'POST', body: { room_id: s.room.id, match_id: s.match.id, recipient_user_id: target, gift_code: h.id, quantity: 1, idempotency_key: crypto.randomUUID() } }); }
      catch (e) { if (e.data && typeof e.data.balance === 'number') { e.bakiye = e.data.balance; s.wallet = e.data.balance; } throw e; }
      if (typeof r.balance === 'number') s.wallet = r.balance;
      if (typeof r.gul_hakki === 'number') { s.haklar = Object.assign({}, s.haklar, { gul: r.gul_hakki }); toast('🌹 Ücretsiz Gül gönderildi · kalan hak ' + r.gul_hakki); }
      if (r.gift_event) showGift(s, r.gift_event);
      refresh(s).catch(function () {});
      return { bakiye: s.wallet, haklar: s.haklar };
    } });
  }

  /* ---------------- sohbet ---------------- */
  var CHAT_IDLE_MS = 30 * 60 * 1000; // hiç maç yokken son 30 dakika
  function chatCutoff(m) {
    var t = !m ? 0 : (m.status === 'waiting' || m.status === 'running') ? Date.parse(m.created_at) : Date.parse(m.finished_at || m.ends_at || m.created_at);
    return isFinite(t) && t > 0 ? t : -1;
  }
  function resetChat(s) {
    var feed = s.k('feed'); feed.innerHTML = ''; s.msgIds = {}; s.msgPrimed = false;
    loadMsgs(s).catch(function () {});
  }
  async function loadMsgs(s) {
    s.lastMsgs = Date.now();
    var d = await api('/api/rooms/' + s.room.id + '/messages');
    if (S !== s) return;
    var cut = Math.max(s.cutoff > 0 ? s.cutoff : 0, Date.now() - CHAT_IDLE_MS); // maç kesimi ama hiçbir durumda 30 dk'dan eski değil (dün biten maçtan sonra yazılanlar kalmasın)
    var list = (d.messages || []).filter(function (msg) { var t = Date.parse(msg.created_at); return !isFinite(t) || t >= cut - 2000; });
    list.forEach(function (msg) {
      if (s.msgIds[msg.id]) return; s.msgIds[msg.id] = 1;
      var mine = msg.user_id === s.me;
      addLine(s, mine ? 'me' : '', mine ? 'Sen' : (msg.name || 'Üye'), msg.body, mine ? null : msg.user_id);
    });
    if (!s.msgPrimed) { s.msgPrimed = true; if (!list.length) { addLine(s, 'sys', '', 'Sohbeti ilk mesajınla başlat.'); var f = s.k('feed'); if (f.lastChild) f.lastChild.classList.add('empty'); } }
  }
  function addLine(s, cls, who, text, uid, msgId) {
    if (uid && window.RingoSikayet && RingoSikayet.engelliMi && RingoSikayet.engelliMi(uid)) return; // engellenen kişi
    var feed = s.k('feed'), near = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 40;
    if (cls !== 'sys') { var empty = feed.querySelector('.pkl-msg.sys.empty'); if (empty) empty.remove(); }
    var p = document.createElement('p');
    p.className = 'pkl-msg' + (cls ? ' ' + cls : '');
    if (uid) { p.dataset.u = uid; p.dataset.ad = who || ''; }
    if (msgId && uid) p.dataset.id = msgId;
    p.innerHTML = (who ? '<b' + (uid ? ' data-user-profile="' + esc(uid) + '"' : '') + '>' + esc(who) + '</b>' : '') + esc(text);
    feed.appendChild(p);
    while (feed.children.length > 80) feed.removeChild(feed.firstChild);
    if (near || cls === 'me') feed.scrollTop = feed.scrollHeight;
  }
  async function sendMsg(input) {
    var s = S, body = String(input.value || '').trim(); if (!s || !body) return;
    input.value = '';
    try { var r = await api('/api/rooms/' + s.room.id + '/messages', { method: 'POST', body: { body: body } }); if (r.message && !s.msgIds[r.message.id]) { s.msgIds[r.message.id] = 1; addLine(s, 'me', 'Sen', r.message.body); } }
    catch (e) { input.value = body; toast(e.message); }
  }

  // Ringo ekibi: PK yayınını durdur (isteğe bağlı yarışmacıya PK yasağı). Yetki sunucuda denetlenir.
  function modSheet() {
    var s = S, m = s && s.match; if (!s || !m || (m.status !== 'running' && m.status !== 'waiting')) return;
    var old = s.root.querySelector('.pkl-ms'); if (old) old.remove();
    var ids = [m.challenger_id, m.opponent_id].filter(Boolean);
    var el = document.createElement('div'); el.className = 'pkl-ms';
    el.innerHTML = '<div><b>🛑 PK yayınını durdur</b><input maxlength="300" placeholder="Sebep (yarışmacılara gider)">' +
      '<button class="r" data-y="">Sadece durdur</button>' +
      ids.map(function (id) { return '<button class="r" data-y="' + esc(id) + '" data-h="24">Durdur + ' + esc(nameOf(s, id)) + ' 24 sa PK yasağı</button><button class="r" data-y="' + esc(id) + '" data-h="168">Durdur + ' + esc(nameOf(s, id)) + ' 7 gün PK yasağı</button>'; }).join('') +
      '<button data-x="1">Vazgeç</button></div>';
    s.root.appendChild(el);
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-x]')) { el.remove(); return; }
      var b = e.target.closest('[data-y]'); if (!b) return;
      el.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      api('/api/admin/moderasyon', { method: 'POST', body: { action: 'pk_durdur', match_id: m.id, sebep: el.querySelector('input').value, yasak_uid: b.dataset.y || '', yasak_saat: Number(b.dataset.h || 0) } })
        .then(function () { el.remove(); toast('PK durduruldu'); refresh(s, true).catch(function () {}); })
        .catch(function (err) { el.remove(); toast(err.message); });
    });
  }

  // Google Play canlı yayın kuralı: yayın ve sohbet uygulama içinden şikâyet edilebilmeli, kişi engellenebilmeli
  function kucukSheet(s, baslik, dugmeler, tikla) {
    var old = s.root.querySelector('.pkl-ms'); if (old) old.remove();
    var el = document.createElement('div'); el.className = 'pkl-ms';
    el.innerHTML = '<div><b>' + baslik + '</b>' + dugmeler + '<button data-x="1">Vazgeç</button></div>';
    s.root.appendChild(el);
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-x]')) { el.remove(); return; }
      var b = e.target.closest('[data-r]'); if (!b) return; el.remove(); tikla(b.dataset.r, b.dataset.u);
    });
  }
  function raporSheet() {
    var s = S; if (!s) return;
    if (!window.RingoSikayet) { toast('Şikâyet şu an açılamadı.'); return; }
    var m = s.match, ids = m ? [m.challenger_id, m.opponent_id].filter(function (id) { return id && id !== s.me; }) : [];
    if (!ids.length) { toast('Şu an şikâyet edilecek yayın yok. Bir mesajı şikâyet etmek için mesaja dokun.'); return; }
    kucukSheet(s, '🚩 PK yayını', ids.map(function (id) {
      return '<button data-r="rapor" data-u="' + esc(id) + '">🚩 ' + esc(nameOf(s, id)) + ' yayınını şikâyet et</button>' +
        '<button class="r" data-r="engel" data-u="' + esc(id) + '">⛔ ' + esc(nameOf(s, id)) + ' kişisini engelle</button>';
    }).join(''), function (r, uid) {
      if (r === 'rapor') RingoSikayet.ac({ tur: 'pk', id: m.id, kisi: uid, ad: nameOf(s, uid) });
      else RingoSikayet.engelle({ id: uid, ad: nameOf(s, uid) });
    });
  }
  function mesajSheet(msgId, uid, ad, metin) {
    var s = S; if (!s || !window.RingoSikayet || uid === s.me) return;
    kucukSheet(s, esc(ad) + '<small style="display:block;font:400 11px Arial;color:#cdbbe2;margin-top:4px">' + esc(String(metin || '').slice(0, 90)) + '</small>',
      (window.RingoProfile ? '<button data-r="profil">👤 Profili gör</button>' : '') +
      '<button data-r="rapor">🚩 Mesajı şikâyet et</button><button class="r" data-r="engel">⛔ Kişiyi engelle</button>',
      function (r) {
        if (r === 'profil') window.RingoProfile.open(uid);
        else if (r === 'rapor') RingoSikayet.ac({ tur: 'pk_mesaj', id: msgId, uid: uid, ad: ad });
        else RingoSikayet.engelle({ id: uid, ad: ad });
      });
  }

  async function leave() {
    var s = S; if (!s) return;
    try { await api('/api/rooms/' + s.room.id + '/leave', { method: 'POST', body: {} }); } catch (e) { toast(e.message); return; }
    if (s.o.onClose) s.o.onClose(); else close();
  }

  var toastT = 0;
  function toast(text) {
    var s = S; if (!s || !text) return;
    var t = s.k('toast'); t.textContent = text; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }

  function close() {
    var s = S; if (!s) return;
    S = null;
    s.timers.forEach(clearInterval);
    if (s.onVis) document.removeEventListener('visibilitychange', s.onVis);
    clearTimeout(s.gizliT);
    if (s.onEngel) window.removeEventListener('ringo-engel', s.onEngel);
    try { if (s.live && s.live.disconnect) s.live.disconnect(); } catch (_) {}
    try { clearInterval(s.rtPing); if (s.rt) { var w = s.rt; s.rt = null; w.close(1000, 'bye'); } } catch (_) {}
    stopPub(s, true);
    Object.keys(s.subs).forEach(function (n) { try { s.subs[n].pc.close(); } catch (_) {} });
    s.subs = {};
    try { if (window.RingoHediye && RingoHediye.panelKapat) RingoHediye.panelKapat(); } catch (_) {}
    s.root.remove(); document.body.classList.remove('pkl-open');
  }

  window.addEventListener('pagehide', function () { if (S && (S.pub.pc || S.pub.send)) stopPub(S, true); });
  window.RingoPkLive = { open: open, close: close };
})();

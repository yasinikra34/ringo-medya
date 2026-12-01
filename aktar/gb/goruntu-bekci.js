import { db } from 'hatchable';
import { bildir, TURLER } from '../lib/goruntu-bekci.js';
import { guard } from '../lib/ringo-guard.js';

// Görüntü Bekçisi bildirimi (public/assets/ringo-goruntu-bekci.js). Görüntü YOK; yalnız skor.
// POST { tur:'pk'|'dj'|'oda', id, kisi, taraf:'kendi'|'izleyici', skor:0..1 } → { ok, durdu }
export const access = 'user';
export const methods = ['POST'];

export default async function (req, res) {
  if (!guard(req, res, 'goruntu-bekci', { n: 20 })) return; // kişi başı istek sınırı
  const uid = String(req.user.id), b = req.body || {};
  const tur = String(b.tur || ''), id = String(b.id || '').slice(0, 80), taraf = String(b.taraf || '');
  const kisi = taraf === 'kendi' ? uid : String(b.kisi || '').slice(0, 160);
  if (!TURLER.includes(tur) || !id || !kisi || !['kendi', 'izleyici'].includes(taraf)) return res.status(400).json({ ok: false, error: 'Geçersiz bildirim.' });
  if (taraf === 'izleyici' && kisi === uid) return res.json({ ok: true, durdu: false });
  try {
    if (taraf === 'izleyici') { // bir günden yeni hesapların izleyici bildirimi sayılmaz (sahte hesapla rakip PK'sını durdurmaya karşı)
      const u = await db.query(`SELECT created_at < now() - interval '1 day' AS eski FROM users WHERE id = $1`, [uid]);
      if (!u.rows[0] || !u.rows[0].eski) return res.json({ ok: true, durdu: false });
    }
    const r = await bildir({ tur, id, kisi, bildiren: uid, taraf, skor: b.skor });
    return res.json({ ok: true, durdu: r.durdu });
  } catch (e) {
    console.error('goruntu_bekci', e?.message || e);
    return res.status(500).json({ ok: false });
  }
}

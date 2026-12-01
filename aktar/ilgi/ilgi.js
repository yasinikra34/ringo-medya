import { db } from 'hatchable';
import { ILGILER, ILGI_MAX, KONU_MAX, ilgiTemizle } from '../lib/ilgi.js';
import { guard } from '../lib/ringo-guard.js';

// İlgi alanları (public/assets/ringo-ilgi.js)
//   GET                                   → { ilgi: [...], katalog }
//   POST { ilgi: [...] }                  → kendi ilgi alanlarım (0–5)
//   POST { action:'ajans', agency_id, konular:[...] } → ajans konuları (0–3; yalnız Ajans Sahibi/Yöneticisi)
export const access = 'user';
export const methods = ['GET', 'POST'];
const UUID = /^[0-9a-f-]{36}$/i;

export default async function (req, res) {
  if (!guard(req, res, 'ilgi')) return;
  const uid = String(req.user.id);
  try {
    if (req.method === 'GET') {
      const r = await db.query('SELECT ilgi FROM ringo_profiles WHERE user_id = $1', [uid]);
      return res.json({ ok: true, ilgi: (r.rows[0] && r.rows[0].ilgi) || [], katalog: ILGILER });
    }
    const b = req.body || {};
    if (b.action === 'ajans') {
      const aid = String(b.agency_id || '');
      if (!UUID.test(aid)) return res.status(400).json({ ok: false, error: 'Geçersiz ajans.' });
      const lv = await db.query('SELECT ringo_agency_level_of($1,$2) AS level', [aid, uid]);
      if (Number(lv.rows[0]?.level ?? -1) < 3) return res.status(403).json({ ok: false, error: 'Konuları yalnız Ajans Sahibi ve Ajans Yöneticisi seçebilir.' });
      const konular = ilgiTemizle(b.konular, KONU_MAX);
      await db.query(`UPDATE ringo_agencies SET konular = ARRAY(SELECT jsonb_array_elements_text($2::jsonb)), updated_at = now() WHERE id = $1`, [aid, JSON.stringify(konular)]);
      return res.json({ ok: true, konular });
    }
    const ilgi = ilgiTemizle(b.ilgi, ILGI_MAX);
    const q = await db.query(`UPDATE ringo_profiles SET ilgi = ARRAY(SELECT jsonb_array_elements_text($2::jsonb)), updated_at = now() WHERE user_id = $1 RETURNING ilgi`, [uid, JSON.stringify(ilgi)]);
    if (!q.rows.length) return res.status(409).json({ ok: false, error: 'Önce profilini tamamla.' });
    return res.json({ ok: true, ilgi: q.rows[0].ilgi });
  } catch (e) {
    console.error('ilgi', e?.message || e);
    return res.status(500).json({ ok: false, error: 'Kaydedilemedi.' });
  }
}

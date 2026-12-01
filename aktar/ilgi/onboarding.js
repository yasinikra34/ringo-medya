import { db, storage } from 'hatchable';
import { COUNTRY_SET } from '../lib/countries.js';
import crypto from 'node:crypto';

const WELCOME_TOKENS = 50;    // küçük hediyeleri (gül, kalp) denemeye yeter, rozet almaya yetmez
const WELCOME_POINTS = 1000;  // oyunlar için başlangıç Ringo Puanı
import { iceriyorMu } from '../lib/kufur.js';
import { ilgiTemizle, KAYIT_MIN } from '../lib/ilgi.js';
import { guard } from '../lib/ringo-guard.js';
import { kayitEpostaKontrol } from '../lib/eposta-kontrol.js';

// İlk giriş bilgi formu.
// GET  → { completed, terms_version, profile: { display_name, avatar_url }, data? }
// POST { display_name, birth_date: 'YYYY-MM-DD', gender: 'male'|'female', country: 'TR', accept: true, ilgi?: ['oyun',…] (gönderilirse en az 3) }
// 18 yaş kuralı burada ve veritabanı tetikleyicisinde zorunlu. Doğum tarihi/cinsiyet/ülke herkese açık profile yazılmaz.
export const access = 'user';
export const methods = ['GET', 'POST'];

// Kullanım Koşulları / Gizlilik / Platform Kuralları metin sürümü. Metinler değişince artırılır; herkes yeniden onaylar.
export const TERMS_VERSION = '2026-11-15';

const NAME_MIN = 2, NAME_MAX = 24;
const cleanName = v => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();

function ageOn(birth, today) {
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const m = today.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) age--;
  return age;
}

export default async function (req, res) {
  if (!guard(req, res, 'onboarding')) return; // kişi başı istek sınırı (Play madde 4)
  const userId = String(req.user.id);
  try {
    if (req.method === 'GET') {
      const [o, p] = await Promise.all([
        db.query('SELECT birth_date, gender, country, terms_version FROM ringo_user_onboarding WHERE user_id=$1', [userId]),
        db.query('SELECT display_name, avatar_key FROM ringo_profiles WHERE user_id=$1', [userId])
      ]);
      const row = o.rows[0];
      const prof = p.rows[0] || {};
      const avatar = prof.avatar_key ? await storage.url(prof.avatar_key).catch(() => null) : null;
      return res.json({
        ok: true,
        completed: !!row && row.terms_version === TERMS_VERSION,
        terms_version: TERMS_VERSION,
        profile: { display_name: prof.display_name || req.user.name || '', avatar_url: avatar },
        data: row ? { birth_date: String(row.birth_date).slice(0, 10), gender: row.gender, country: row.country } : null
      });
    }

    const b = req.body || {};
    const name = cleanName(b.display_name);
    if ([...name].length < NAME_MIN || [...name].length > NAME_MAX) return res.status(400).json({ ok: false, code: 'name', error: 'Adın 2–24 karakter olmalı.' });
    if (iceriyorMu(name)) return res.status(400).json({ ok: false, code: 'name', error: 'Adında uygunsuz ifade var.' });

    const bd = String(b.birth_date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bd)) return res.status(400).json({ ok: false, code: 'birth', error: 'Doğum tarihini seç.' });
    const birth = new Date(bd + 'T00:00:00Z');
    if (Number.isNaN(birth.getTime()) || birth.toISOString().slice(0, 10) !== bd || birth.getUTCFullYear() < 1900) return res.status(400).json({ ok: false, code: 'birth', error: 'Doğum tarihini seç.' });
    const age = ageOn(birth, new Date());
    if (age < 18) return res.status(403).json({ ok: false, code: 'underage', error: "Ringo'yu kullanmak için 18 yaşından büyük olmalısın." });
    if (age > 120) return res.status(400).json({ ok: false, code: 'birth', error: 'Doğum tarihini kontrol et.' });

    const gender = String(b.gender || '');
    if (!['male', 'female'].includes(gender)) return res.status(400).json({ ok: false, code: 'gender', error: 'Cinsiyetini seç.' });

    const country = String(b.country || '').toUpperCase();
    if (!COUNTRY_SET.has(country)) return res.status(400).json({ ok: false, code: 'country', error: 'Ülkeni seç.' });

    if (b.accept !== true) return res.status(400).json({ ok: false, code: 'consent', error: 'Devam etmek için onay kutusunu işaretle.' });
    // İlgi alanları (yeni kayıt formu gönderir; eski önbellekteki form göndermezse dokunulmaz)
    const ilgi = b.ilgi === undefined ? null : ilgiTemizle(b.ilgi);
    if (ilgi && ilgi.length < KAYIT_MIN) return res.status(400).json({ ok: false, code: 'ilgi', error: 'En az 3 ilgi alanı seç.' });

    // Sahte/çoklu hesap önlemi: yalnız ilk kayıtta (koşul güncellemesinde yeniden onaylayan eski hesaplar etkilenmez)
    const ilk = !(await db.query('SELECT 1 FROM ringo_user_onboarding WHERE user_id=$1', [userId])).rows.length;
    if (ilk) {
      let email = req.user?.email || '';
      if (!email) { try { email = (await db.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0]?.email || ''; } catch (_) {} }
      const ek = await kayitEpostaKontrol(userId, email);
      if (!ek.ok) return res.status(403).json({ ok: false, code: ek.code, error: ek.error });
    }

    await db.transaction([
      { sql: `INSERT INTO ringo_profiles (user_id, display_name, ilgi) VALUES ($1, $2, COALESCE(ARRAY(SELECT jsonb_array_elements_text($3::jsonb)), '{}'))
              ON CONFLICT (user_id) DO UPDATE SET display_name=EXCLUDED.display_name, ilgi=CASE WHEN $3::jsonb IS NULL THEN ringo_profiles.ilgi ELSE ARRAY(SELECT jsonb_array_elements_text($3::jsonb)) END, updated_at=now()`, params: [userId, name, ilgi ? JSON.stringify(ilgi) : null] },
      { sql: `INSERT INTO ringo_user_onboarding (user_id, birth_date, gender, country, terms_version, accepted_at)
              VALUES ($1, $2::date, $3, $4, $5, now())
              ON CONFLICT (user_id) DO UPDATE SET birth_date=EXCLUDED.birth_date, gender=EXCLUDED.gender, country=EXCLUDED.country,
                terms_version=EXCLUDED.terms_version, accepted_at=now()`, params: [userId, bd, gender, country, TERMS_VERSION] },
      { sql: 'INSERT INTO ringo_consent_log (user_id, terms_version) VALUES ($1, $2)', params: [userId, TERMS_VERSION] }
    ]);
    // Hoş geldin hediyesi: BİR KEZ 50 jeton + 1.000 Ringo Puanı (puan oyun içindir; paraya/jetona çevrilmez).
    let welcome = null;
    try {
      const w = await db.query(`WITH g AS (
          INSERT INTO ringo_welcome_grants (user_id, email_key, tokens, points)
          SELECT $1::text, nullif(lower(btrim(coalesce((SELECT u.email FROM users u WHERE u.id = $1::text), ''))), ''), $4::int, $5::int
          ON CONFLICT DO NOTHING RETURNING user_id
        ), wl AS (
          INSERT INTO ringo_wallet_ledger (id, user_id, delta, reason, reference_id, metadata)
          SELECT $2::uuid, $1::text, $4::int, 'welcome_bonus', 'welcome:' || $1::text, '{}'::jsonb FROM g RETURNING id
        ), wb AS (
          INSERT INTO ringo_wallets (user_id, balance) SELECT $1::text, $4::int FROM wl
          ON CONFLICT (user_id) DO UPDATE SET balance = ringo_wallets.balance + $4::int, updated_at = now() RETURNING balance
        ), pl AS (
          INSERT INTO ringo_points_ledger (id, user_id, delta, reason, reference_id)
          SELECT $3::uuid, $1::text, $5::int, 'welcome_bonus', 'welcome:' || $1::text FROM g RETURNING delta
        ), pb AS (
          INSERT INTO ringo_points_accounts (user_id, balance, lifetime_earned) SELECT $1::text, $5::int, $5::int FROM pl
          ON CONFLICT (user_id) DO UPDATE SET balance = ringo_points_accounts.balance + $5::int,
            lifetime_earned = ringo_points_accounts.lifetime_earned + $5::int, updated_at = now() RETURNING balance
        ) SELECT (SELECT balance FROM wb) AS tokens, (SELECT balance FROM pb) AS points`,
        [userId, crypto.randomUUID(), crypto.randomUUID(), WELCOME_TOKENS, WELCOME_POINTS]);
      if (w.rows[0] && w.rows[0].tokens != null) welcome = { tokens: WELCOME_TOKENS, points: WELCOME_POINTS };
    } catch (e) { console.warn('welcome_bonus', e?.message || e); }
    return res.json({ ok: true, completed: true, welcome });
  } catch (error) {
    if (/ringo_underage/.test(String(error?.message || ''))) return res.status(403).json({ ok: false, code: 'underage', error: "Ringo'yu kullanmak için 18 yaşından büyük olmalısın." });
    console.error('onboarding', error?.message || error);
    return res.status(500).json({ ok: false, code: 'save', error: 'Kaydedilemedi. Lütfen tekrar dene.' });
  }
}

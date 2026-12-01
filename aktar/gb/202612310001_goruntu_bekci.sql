-- Görüntü Bekçisi: telefonda çalışan yapay zekâ (NSFW) taramasının bildirimleri. Görüntü sunucuya GELMEZ; yalnız skor ve bağlam.
-- taraf: 'kendi' (yayıncının kendi telefonu kendi kamerasında algıladı) | 'izleyici' (izleyicinin telefonu gelen yayında algıladı) | 'sistem' (otomatik yaptırım uygulandı)
CREATE TABLE IF NOT EXISTS ringo_goruntu_ihlal (
  id bigserial PRIMARY KEY,
  tur text NOT NULL CHECK (tur IN ('pk', 'dj', 'oda')),
  hedef_id text NOT NULL CHECK (char_length(hedef_id) <= 80),
  kisi text NOT NULL,
  bildiren text NOT NULL,
  taraf text NOT NULL CHECK (taraf IN ('kendi', 'izleyici', 'sistem')),
  skor real NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ringo_goruntu_ihlal_kisi_idx ON ringo_goruntu_ihlal (kisi, created_at DESC);
CREATE INDEX IF NOT EXISTS ringo_goruntu_ihlal_hedef_idx ON ringo_goruntu_ihlal (tur, hedef_id, created_at DESC);

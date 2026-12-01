-- İlgi alanları: kullanıcı en çok 5 (lib/ilgi.js kataloğu), ajans/odalar en çok 3 konu. "Sana uygun" eşleşmesi bunlarla.
ALTER TABLE ringo_profiles ADD COLUMN IF NOT EXISTS ilgi text[] NOT NULL DEFAULT '{}';
ALTER TABLE ringo_agencies ADD COLUMN IF NOT EXISTS konular text[] NOT NULL DEFAULT '{}';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ringo_profiles_ilgi_sinir') THEN
    ALTER TABLE ringo_profiles ADD CONSTRAINT ringo_profiles_ilgi_sinir CHECK (cardinality(ilgi) <= 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ringo_agencies_konular_sinir') THEN
    ALTER TABLE ringo_agencies ADD CONSTRAINT ringo_agencies_konular_sinir CHECK (cardinality(konular) <= 3);
  END IF;
END $$;

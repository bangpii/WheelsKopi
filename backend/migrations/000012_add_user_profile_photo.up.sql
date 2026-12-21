-- Foto profil user (opsional). Terpisah dari ktp_file agar foto KTP tidak
-- ikut tampil sebagai avatar di navigasi.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS profile_photo text;
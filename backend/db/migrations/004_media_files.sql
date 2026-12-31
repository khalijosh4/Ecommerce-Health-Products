-- Optional DB backup for uploaded product images so they survive file loss / redeploys.
CREATE TABLE IF NOT EXISTS media_files (
  filename   VARCHAR(120) PRIMARY KEY,
  mime_type  VARCHAR(60) NOT NULL,
  data       LONGBLOB NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

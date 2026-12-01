-- Remarks on a claim. A NOTE is left by whoever changes the status (e.g. what
-- the finance office should look at); ADVICE is the reviewer's answer while
-- the claim is in that advice stage. stage is the claim's status at the time.
CREATE TABLE claim_remarks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  claim_id INT UNSIGNED NOT NULL,
  stage VARCHAR(20) NOT NULL,
  kind ENUM('NOTE','ADVICE') NOT NULL DEFAULT 'ADVICE',
  remark TEXT NOT NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_claim_remarks_claim (claim_id, created_at),
  CONSTRAINT fk_claim_remarks_claim FOREIGN KEY (claim_id) REFERENCES claims (id) ON DELETE CASCADE,
  CONSTRAINT fk_claim_remarks_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

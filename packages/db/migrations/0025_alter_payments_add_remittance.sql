-- Each tranche is paid out of one funder remittance of the claim's project.
-- The remittance's rates convert the tranche, and its net balance (received
-- less the tranches paid from it) caps what can be paid. NULL only on
-- tranches recorded before this existed.
ALTER TABLE payments
  ADD COLUMN remittance_id INT UNSIGNED NULL AFTER claim_id,
  ADD KEY idx_payments_remittance (remittance_id),
  ADD CONSTRAINT fk_payments_remittance FOREIGN KEY (remittance_id) REFERENCES remittances (id) ON DELETE RESTRICT;

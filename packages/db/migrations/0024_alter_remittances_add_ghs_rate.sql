-- Every remittance carries the rate between the project's currency and Ghana
-- cedis, taken from (and tied to) an entry in the exchange-rate register:
-- 1 project currency = ghs_rate GHS. Tranches paid from the remittance are
-- converted at this rate, and the project's expenditure report and balance
-- statement show cedi equivalents with it. GHS projects use 1.
ALTER TABLE remittances
  ADD COLUMN ghs_rate DECIMAL(24,10) NULL AFTER exchange_rate,
  ADD COLUMN rate_id INT UNSIGNED NULL AFTER ghs_rate,
  ADD KEY idx_remittances_rate (rate_id),
  ADD CONSTRAINT fk_remittances_rate FOREIGN KEY (rate_id) REFERENCES exchange_rates (id) ON DELETE RESTRICT;

UPDATE remittances r JOIN projects p ON p.id = r.project_id
   SET r.ghs_rate = CASE
         WHEN p.currency = 'GHS' THEN 1
         WHEN r.currency = 'GHS' AND r.exchange_rate > 0 THEN 1 / r.exchange_rate
       END
 WHERE r.ghs_rate IS NULL;

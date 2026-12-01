-- Claims can be sent for advice before a decision: to the finance office
-- (accountant), the grant office (grant officer) or the administration.
-- status_changed_at marks when the claim entered its current status, so an
-- advice stage is "awaiting advice" until a remark is given after it.
ALTER TABLE claims
  MODIFY status ENUM('PENDING','PROCESSING','FINANCE_ADVICE','GRANT_ADVICE','ADMIN_ADVICE','APPROVED','DECLINED')
    NOT NULL DEFAULT 'PENDING',
  ADD COLUMN status_changed_at TIMESTAMP NULL AFTER status;

UPDATE claims SET status_changed_at = updated_at WHERE status_changed_at IS NULL;

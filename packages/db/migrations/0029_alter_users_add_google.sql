-- Google sign-in. An account is matched by email the first time someone signs
-- in with Google and then bound to that Google account (google_sub), so a
-- later change of email on either side can't hand the account to someone
-- else. Google never creates accounts; an administrator adds them.
ALTER TABLE users
  ADD COLUMN google_sub VARCHAR(255) NULL AFTER password_hash,
  ADD COLUMN avatar_url VARCHAR(500) NULL AFTER google_sub,
  ADD UNIQUE KEY uq_users_google_sub (google_sub);

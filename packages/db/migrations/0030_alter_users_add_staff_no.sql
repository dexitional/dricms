-- Optional UCC staff number on a sign-in account. It is used only to show the
-- person's UCC staff photo (components/admin/page.tsx uccPhotoUrl); accounts
-- without one show initials. Investigator accounts fall back to the staff
-- number on their investigator record.
ALTER TABLE users
  ADD COLUMN staff_no VARCHAR(40) NULL AFTER email;

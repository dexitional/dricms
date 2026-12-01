-- The grant officer reviews claims sent to the grant office for advice.
ALTER TABLE users
  MODIFY role ENUM('administrator','director','accountant','clerk','investigator','grant_officer') NOT NULL;

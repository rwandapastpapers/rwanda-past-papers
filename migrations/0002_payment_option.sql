-- Additive migration: record which of the two MTN destinations received payment.
-- Existing rows remain NULL and all existing payment data is preserved.
ALTER TABLE payments ADD COLUMN payment_option TEXT
  CHECK (payment_option IN ('mtn_option_1', 'mtn_option_2'));

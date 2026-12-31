-- Add a per-submission customer secret hash for automatic post-approval access.
-- Existing payments remain valid; NULL keeps legacy/manual approval compatible.
ALTER TABLE payments ADD COLUMN customer_token_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_customer_token_hash
  ON payments(customer_token_hash)
  WHERE customer_token_hash IS NOT NULL;

-- Allow guest checkout (no account required).
ALTER TABLE orders
  MODIFY user_id INT UNSIGNED NULL,
  ADD COLUMN guest_token VARCHAR(64) NULL AFTER user_id,
  ADD KEY idx_orders_guest_token (guest_token);

-- Tranzit failure codes such as 'insufficient_balance' are longer than Daraja's numbers.
-- merchant_request_id now holds our own request_id and is used to match webhooks.
ALTER TABLE payments
  MODIFY result_code VARCHAR(40) NULL,
  ADD KEY idx_payments_merchant_request (merchant_request_id);

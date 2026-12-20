-- Zamtel is the only active SMS provider until the other gateways are re-approved.
UPDATE "CommCloudProvider"
SET "isActive" = false,
    "status" = 'disabled',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "channel" = 'SMS'
  AND LOWER("providerType") NOT IN ('zamtel', 'zamtel-bulk');

-- Do not leave schools pointed at a disabled provider. Their credentials remain
-- stored for audit/reference, but SMS must be explicitly configured with Zamtel.
UPDATE "CommunicationSettings"
SET "smsEnabled" = false,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "smsProvider" IS NULL
   OR LOWER("smsProvider") NOT IN ('zamtel', 'zamtel-bulk');

UPDATE "SystemProvider"
SET "isDefault" = false,
    "status" = 'Disabled',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE LOWER("channel") = 'sms'
  AND LOWER("type") NOT IN ('zamtel', 'zamtel-bulk');

-- Beem failures are historical and should not continue to appear as the current
-- parent delivery state after the provider is retired.
UPDATE "Parent"
SET "credentialDeliveryError" = NULL,
    "credentialDeliveryStatus" = NULL,
    "credentialDeliveryUpdatedAt" = CURRENT_TIMESTAMP
WHERE LOWER(COALESCE("credentialDeliveryError", '')) LIKE '%beem%';

-- GLAMNET policy (Terms & Conditions, November 2026): the introductory launch rates.
--   §4.2  0% marketplace commission on every booking, a flat 2% payment
--         processing allocation, a £0.50 customer booking fee.
--   §5.2  late cancellations and no-shows forfeit up to 50% of the booking.
-- Published as a new rate row so bookings already made keep the rates they
-- were made under. Only needed where an admin has already published rates:
-- with no row at all the code's defaults (the same launch rates) apply. The
-- travel fee and own-link booking fee carry over unchanged.
INSERT INTO "PlatformFeeConfig" (
    "id", "discoveryCommissionBps", "repeatCommissionBps", "cardFeeBps",
    "trustFeeMinor", "directTrustFeeMinor", "lateCancellationFeeBps",
    "noShowFeeBps", "travelFeeMinor", "note", "createdBy", "createdAt"
)
SELECT
    'glamnet_policy_launch_rates', 0, 0, 200,
    50, latest."directTrustFeeMinor", 5000,
    5000, latest."travelFeeMinor",
    'GLAMNET policy: introductory launch rates (0% commission, 2% processing, 50% late/no-show).',
    'policy-migration', CURRENT_TIMESTAMP
FROM (
    SELECT "directTrustFeeMinor", "travelFeeMinor"
    FROM "PlatformFeeConfig"
    ORDER BY "createdAt" DESC
    LIMIT 1
) AS latest
ON CONFLICT ("id") DO NOTHING;

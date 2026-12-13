-- Run after migration_auth_otps.sql. Keep one Google signup OTP per email so
-- concurrent requests cannot create independent challenges for the same inbox.
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_otps_google_signup_email
    ON public.auth_otps (email)
    WHERE type = 'GOOGLE_REGISTER';

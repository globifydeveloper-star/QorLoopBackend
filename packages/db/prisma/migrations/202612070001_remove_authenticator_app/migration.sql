-- Remove the authenticator app (TOTP) and its recovery codes. Sign-in on a new device and every step-up now use only
-- the one-time code emailed to the user (ADR 021, login_challenges.method = 'email').

-- Open authenticator challenges can no longer be answered: close them so the users simply sign in again.
DELETE FROM "login_challenges" WHERE "method" = 'totp';
ALTER TABLE "login_challenges" DROP CONSTRAINT "login_challenges_method_check";
ALTER TABLE "login_challenges" ADD CONSTRAINT "login_challenges_method_check" CHECK ("method" IN ('email', 'link'));

DROP TABLE "recovery_codes";

ALTER TABLE "users"
  DROP COLUMN "mfa_secret",
  DROP COLUMN "pending_mfa_secret",
  DROP COLUMN "pending_mfa_expires_at",
  DROP COLUMN "last_totp_step";

-- "Require an authenticator app for everyone" is gone with the app.
ALTER TABLE "tenant_settings" DROP COLUMN "mfa_required_for_all";

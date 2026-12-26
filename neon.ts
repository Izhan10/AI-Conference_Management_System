import { defineConfig } from "@neon/config/v1";

// Seeded by `neon config init --from-branch` from production.
// The AI Gateway is not readable from a branch (always available, credential-gated), so add
// `aiGateway: true` if the policy should declare it.
export default defineConfig({
  preview: {
    realtime: true,
  },
  auth: true,
  buckets: {
    uploads: { access: "private" },
  },
  functions: {
    api: {
      name: "AICMS API",
      // Prebuilt by `npm run build:neon` (scripts/build-neon-function.mjs):
      // an ESM bundle plus the linux-arm64 argon2 addon, shipped as-is.
      source: "./server/deploy/api",
      bundler: "none",
      env: {
        // The deployment has no SMTP provider configured yet, so production
        // validation (which requires SMTP) is not enabled. This is a demo
        // deployment; configure SMTP and switch to production for real use.
        NODE_ENV: "development",
        APP_ORIGIN: "https://aicms-conference-system.netlify.app",
        APP_URL: "https://aicms-conference-system.netlify.app",
        API_PUBLIC_URL: "https://aicms-conference-system.netlify.app",
        REQUIRE_EMAIL_VERIFICATION: "false",
        // Hosted demo deployment: allow the demo user switcher for seeded
        // @aicms.local test accounts only (never for real user accounts).
        ENABLE_DEV_SWITCHER: "true",
        DEV_SWITCHER_ALLOW_REMOTE: "true",
        MAIL_TRANSPORT: "file",
        MAIL_OUTBOX_DIR: "/tmp/.mail-outbox",
        STORAGE_ROOT: "/tmp/storage",
        STORAGE_BUCKET: "uploads",
        SESSION_COOKIE_NAME: "aicms_session",
        TRUST_PROXY: "1",
        LOG_LEVEL: "info",
        AUTH_SECRET: { value: process.env.AUTH_SECRET, required: true },
        TWO_FACTOR_ENCRYPTION_KEY: { value: process.env.TWO_FACTOR_ENCRYPTION_KEY, required: true },
        // Optional OAuth providers; unset variables leave the provider disabled.
        OAUTH_GOOGLE_CLIENT_ID: {
          value: process.env.OAUTH_GOOGLE_CLIENT_ID,
          required: false,
        },
        OAUTH_GOOGLE_CLIENT_SECRET: {
          value: process.env.OAUTH_GOOGLE_CLIENT_SECRET,
          required: false,
        },
      },
    },
  },
});

# FairDraw — Transparent Social Media Giveaway Picker
**Live product: https://fairdrawapp.com**

FairDraw is a **web and mobile app that runs fair, verifiable giveaways on Instagram and TikTok comments**. The organizer pastes the link of a post, the system extracts the comments, applies the rules (one entry per person, minimum mentions, keywords, exclusions), animates the draw and issues a **public certificate** of the result. It was developed under the name *LuckyPick* and later renamed FairDraw for brand reasons; this repository is the FairDraw code base.

> **Showcase copy.** Secrets, logs, one-off admin scripts, native Android/iOS projects and generated SEO pages were removed. All keys are read from environment variables (`VITE_FIREBASE_*`, Firebase secrets). It is published to show the architecture and code quality, not to be deployed as-is.

## Features
- **Draw from a link:** Instagram and TikTok posts (URL validation, short-link resolution, creator lookup through oEmbed).
- **Rules:** unique entries, mentions, keyword filters, configurable number of winners, plan-based comment limits.
- **12 animated draw engines** to present the result live or record it as a video: Casino, Vegas Vault, Cyber Matrix, Neon Synthwave, Gold Luxury, Cosmic Portal, Orbital Breach, SpaceX Drop, F1 Photo Finish, Glass Aurora, FUT Holographic, Sports Arena, plus a cinematic engine with generated sound effects (`audioFX.js`).
- **Verifiable results:** every draw is locked, finalized and stored; a **public certificate** (SVG, route `CertificateRoute`) can be shared.
- **AI mode:** winners can also be chosen with Gemini by criteria (e.g. best answer), with prompt-injection filtering.
- **Coins and plans:** wallet of coins, regional pricing, subscriptions, and payments by card (LemonSqueezy), in-app purchases (RevenueCat) and crypto (NOWPayments).
- **Multilingual:** large i18n layer, localized landing pages, a blog with automatic translation and server-side rendering for SEO (`renderLandingPage`, `renderBlogPost`, `renderSitemap`).
- **Mobile apps:** the same React code packaged with **Capacitor** for Android and iOS, built with Codemagic.
- **Promo videos:** a **Remotion** project generates the marketing videos.

## Architecture
```
app/         React 18 + Vite + Firebase Auth/Firestore + Capacitor
functions/   Firebase Cloud Functions (Node) — all backend logic
remotion/    Remotion video templates
firebase.json, firestore.rules, firestore.indexes.json, storage.rules
```
**Cloud Functions (≈45 endpoints/triggers)**, grouped:
| Area | Functions |
|---|---|
| Draw lifecycle | `extractComments`, `processDraw`, `confirmDraw`, `finalizeSorteo`, `finalizeFileDraw`, `cancelDraw`, `processAIWinners`, `getResults`, `cleanupStuckRuns`, `refundFailedRun` |
| Users and sessions | `onUserCreated/Updated`, `setUserRegion`, `getSession`, `reportSession`, `revokeTokens`, `deleteAccount`, `finalizeTerms`, `gdprAutoPurge` |
| Billing | `createCheckout`, `lemonSqueezyWebhook`, `revenuecatWebhook`, `createCryptoPayment`, `cryptoWebhook`, `createPersonalCryptoPayment`, `checkPersonalCryptoPayments`, `spendCoin`, `adminCreditCoins` |
| Content / SEO | `renderLandingPage`, `renderBlogPost`, `renderSitemap`, `renderCert`, `translateBlogPost`, `uploadFlyer`, `proxyImage` |
| Admin | `adminDeleteUser`, `adminGetSorteosLog`, `getDebugLogs`, `checkScraperStatus` |

## Security work (`functions/src/utils`)
Built against **OWASP ASVS Level 3** and covered by `test_asvs_l3_compliance.js`:
- AES-GCM encryption of stored sessions with derived keys and key migration;
- timing-safe comparisons, per-user and per-IP rate limiting (Firestore and in-memory), audit log of admin actions;
- SSRF protection (private-IP blocking), image **magic-number** validation, SVG/XML escaping, null-byte sanitizing;
- masking of IDs and e-mails in logs, trusted client-IP resolution, session leases and locks to avoid double processing;
- prompt-injection detection before sending user text to the LLM.

## Stack
React 18 · Vite · Capacitor 8 · Firebase (Auth, Firestore, Cloud Functions, Storage, Hosting) · Google Cloud · Node.js · Gemini (`@google/genai`) · Remotion · Codemagic · RevenueCat · LemonSqueezy · NOWPayments

## Run locally (frontend)
```bash
cd app && npm install
# create .env.local with the VITE_FIREBASE_* values of your own Firebase project
npm run dev
```
Functions: `cd functions && npm install && firebase emulators:start --only functions,firestore`.

A venture of **Marshall Angle LLC**. Author: **Erick Ricaurte** — Quito, Ecuador

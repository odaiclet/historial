# Historial for iPhone

This is the native Expo/React Native application. It is separate from the browser prototype in the repository root.

## Offline behavior

Every patient save is committed to `historial.db` first, in the same SQLite transaction that appends an outbox mutation. The UI never waits for the network. Sync runs when the connection becomes suitable, when the app starts, and during iOS background-processing opportunities. Failed writes stay in the outbox and retry later. Version conflicts are retained and marked for review.

## Setup

1. Install Node.js 24 or another version supported by Expo SDK 55.
2. In this `mobile` directory, run `npm install`.
3. Copy `.env.example` to `.env` and configure Supabase and the ward UUID.
4. Apply both SQL migrations in `../supabase/migrations/`.
5. Run `npx expo start` for initial development.
6. Use `npx expo run:ios` or EAS Build for a development build and physical-iPhone testing.

Background tasks must be tested on a physical iPhone; iOS does not run them in the simulator. SQLCipher is enabled and its per-install database key is stored in the iOS Keychain. Because Expo Go does not include SQLCipher, use a native development build (`npx expo run:ios` or EAS Build) for this project.

The current Expo SDK dependency tree reports moderate advisories in transitive CLI/build packages. npm's proposed forced resolution changes incompatible core versions, so it was deliberately not applied. Re-run `npm audit` and `npx expo-doctor@latest` during each SDK upgrade.

## Important limitation

iOS does not expose a reliable signal-strength percentage. The sync policy uses internet reachability and connection class: Wi‑Fi/ethernet, or non-expensive 4G/5G. Regardless of that classification, a failed request never removes its outbox entry.

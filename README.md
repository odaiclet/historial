# Historial mobile

Mobile-first React prototype for obstetric ward handoffs.

## Run locally

```bash
npm install
npm run dev
```

The current slice includes responsive phone layouts, Supabase authentication with password recovery, database-backed professional profiles and service selection, voice dictation when the browser supports it, editable field extraction, urgency sorting, spoken briefs, search, and persistence in `localStorage`.

Without Supabase environment variables, the app runs in a clearly labeled demo-auth mode. See `docs/data-architecture.md` for the production database design and setup sequence.

## Architecture boundary

This prototype intentionally does not send clinical data to a third-party model directly from the browser. The original JSX called the Anthropic endpoint client-side without authentication, which would expose credentials and does not provide the audit, privacy, or failure controls needed for patient data.

The next production slice should replace the local demo extractor and `localStorage` repository with:

1. an on-device SQLite repository;
2. an authenticated sync API and encrypted cloud store;
3. a server-side extraction/brief service with structured output validation;
4. conflict handling, audit events, and explicit offline/sync state;
5. deterministic clinical alert rules reviewed by clinicians. AI urgency should remain advisory and visibly overrideable.

No real patient information should be entered until privacy, security, clinical validation, consent, retention, and regulatory requirements have been reviewed for the intended deployment.


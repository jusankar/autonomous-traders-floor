# Security Specification — Autonomous Traders Firestore Rules

## 1. Data Invariants
1. All trader data, transactions, logs, and portfolio snapshots belong strictly to the authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every subcollection document (`traders`, `transactions`, `logs`, `snapshots`) must match its parent path `{userId}` / `{traderId}` and verify parent existence via `exists(...)`.
3. `ownerId` and `createdAt` are immutable after document creation.
4. Timestamps (`createdAt`, `updatedAt`) must equal `request.time` (server timestamps only).
5. All strings enforce bounded `.size()` limits, `watchlist` is bounded (`1..20`), `holdings` map keys are bounded (`<= 50`), and no ghost/unknown keys are permitted (`hasOnly(...)`).
6. Executed trades (`transactions`), `logs`, and `snapshots` are append-only by the owner (no arbitrary tampering via `update`, only cleanup `delete` by the owner on reset/agent removal).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write** to `/users/u1/traders/t1` without `request.auth`.
2. **Cross-user access**: Authenticated `u2` attempting `get`/`list`/`create`/`update` on `/users/u1/traders/t1`.
3. **Unverified email write**: Authenticated `u1` with `email_verified: false` creating `/users/u1/traders/t1`.
4. **Identity spoofing**: `u1` creating `/users/u1/traders/t1` with `ownerId: "u2"`.
5. **Ghost field / Shadow key**: `u1` creating a trader with extra field `isAdmin: true`.
6. **ID poisoning**: `u1` creating `/users/u1/traders/bad$id!with/invalidchars` or >128 chars.
7. **Watchlist unbounded / wrong type**: `u1` creating a trader with `watchlist: []` or `watchlist` > 20 items or `[123]`.
8. **Client-forged timestamp**: `u1` creating a trader with `createdAt` set to a client-supplied date instead of `request.time`.
9. **Immutable field mutation**: `u1` updating a trader's `ownerId` or `createdAt` or `id`.
10. **Negative cash balance / invalid balance**: `u1` updating a trader with `balance: -500`.
11. **Orphaned transaction**: `u1` creating a transaction under a non-existent `traderId`.
12. **Tampering with executed trade**: `u1` attempting `update` on `/users/u1/traders/t1/transactions/tx1`.

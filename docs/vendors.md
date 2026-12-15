# Vendors

Companies a school buys from (books, uniforms, stationery…). Each vendor is a profile with its own sign-in, like support staff.

## Who does what

| Side         | Pages                                   | Can do                                                            |
| ------------ | --------------------------------------- | ----------------------------------------------------------------- |
| School Admin | Vendors, Vendor Orders, Vendor Messages | Add vendors, place and track orders, chat with each vendor        |
| Vendor       | Dashboard, Orders, Messages             | See only its own orders, update them, chat with the school office |

Permissions: `vendors.manage` (school side) and `vendors.self` (the vendor). A vendor's session reaches only `/school/vendors` and the school's branding (`auth/guards.ts`).

## Order status

| Who    | Can set                                                                                     |
| ------ | ------------------------------------------------------------------------------------------- |
| School | Placed (the order itself), Received, Cancelled (before delivery), Refunded (after it ended) |
| Vendor | Accepted, Packed, Dispatched, Out for delivery, Delivered, or Declined (only while Placed)  |

A vendor may skip a step forward but never go back. Every change is kept with who made it, when, and a note. The rules are in `apps/api/src/modules/vendors/vendor-rules.ts`.

## Live updates

- Messages, read ticks and order changes reach both sides through `GET /school/vendors/stream` (server-sent events).
- The browser keeps one connection per tab, closes it while the tab is hidden, and reconnects by itself.
- Updates are passed on inside one API process (`vendor-live.ts`). Before running more than one API process, put a shared channel (PostgreSQL `LISTEN/NOTIFY` or Redis) behind it.
- A web server in front of the API must not buffer this route.

## Code

- API: `apps/api/src/modules/vendors/`, tests in `apps/api/test/vendors.test.mjs`.
- Web: `apps/web/src/features/vendors/`, data in `apps/web/src/services/server-vendors.ts`.
- Demo schools show read-only samples (`vendors-demo.ts`).

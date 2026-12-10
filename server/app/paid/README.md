# app/paid/ — everything that costs money goes through here

**The rule:** something is paid only if it carries a **stamp signed by this server**.
Phones check the stamp with the server's public key. No stamp → the phone treats it as
not paid (a paid ad is dropped, a ★ PAID badge isn't shown). Paid things never come from
P2P: a peer can pass a stamped post along, but it can't make a stamp.

| File | What it does |
|---|---|
| `stamps.c` | writes and signs the stamps; adds them to items going to phones |
| `accounts.c` | paid accounts: TEST sign-in, the 24-hour rule, "bought something" |
| `checkout.c` | buying a paid ad (TEST mode now: no money, stamp says `test`) |
| `ads.c` | a paid post needs its stamp; paid ads take over older free pixels |

## Stamp texts (what the server signs)

```
gfmap-paid-ad-1\n<post id>\n<kind>\n<cents>\n<at>\n<test 1/0>
gfmap-paid-account-1\n<key>\n<until>\n<test 1/0>
```

## What the phone signs

```
gfmap-paid-signin-1\n<at>\n<key>                                   (TEST sign-in)
gfmap-checkout-1\n<post id>\n<kind>\n<cents>\n<at>\n<key>          (buy an ad)
```

`at` must be within 5 minutes of the server's clock.

## Buying an ad, step by step

1. The phone signs the post (its id is now fixed).
2. `checkout` → the server checks the price (icon 300¢, zone 500¢) and the paid login,
   then (TEST) writes a `paid_ads` row and returns the stamp.
3. `post` → the server only accepts an icon/zone post whose id has a stamp from its author.
4. Older free red pixels under the ad are deleted (takeover).

## Phase 5 (Stripe), later

- `checkout.c`: create a Stripe Checkout session instead of the TEST row.
- `webhooks.c` (new): Stripe says "paid" → write the `paid_ads` row → stamp.
- `tips.c` (new): tips between people.
- `accounts.c`: check a real Google sign-in; `test` becomes 0.

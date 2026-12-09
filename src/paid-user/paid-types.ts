// What a paid account looks like. Separate from the free profile (identity/profile.ts).
// PLACEHOLDER for now: accounts are TEST accounts made on this device.
import { z } from 'zod';

export const PaidAccountSchema = z.object({
  id: z.string().min(8),
  name: z.string().min(1).max(60),
  email: z.string().max(120),          // placeholder like paiduser1@example.com (real Google later)
  picture: z.string().nullable(),
  test: z.boolean(),                    // true until the server checks real Google sign-ins
  signedInAt: z.number().int().nonnegative(),
  deleteAt: z.number().int().nonnegative(), // signedInAt + 24 h, unless they buy something
  boughtAt: z.number().int().nonnegative().nullable(), // first purchase: stops the countdown
});

export type PaidAccount = z.infer<typeof PaidAccountSchema>;

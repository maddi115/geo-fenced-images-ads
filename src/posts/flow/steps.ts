// The 4 steps of making a post, always in this order.
import type { PostKind } from '../post-types';
import { LIFETIME_LABEL } from '../../app/config';
import { PRICE_BY_KIND } from '../posts-store';
import { formatPrice } from '../../payments/checkout';

export const STEPS = [
  { id: 'kind', title: 'What kind' },
  { id: 'where', title: 'Where' },
  { id: 'say', title: 'Say something' },
  { id: 'check', title: 'Check and post' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

export const KINDS: { kind: PostKind; icon: string; title: string; detail: string; paid: boolean }[] = [
  { kind: 'pixel', icon: '🟥', title: 'Red pixel', detail: `Free · ${LIFETIME_LABEL.pixel}`, paid: false },
  { kind: 'icon', icon: '🖼️', title: 'Custom icon', detail: `${formatPrice(PRICE_BY_KIND.icon)} · ${LIFETIME_LABEL.icon}`, paid: true },
  { kind: 'zone', icon: '🗺️', title: 'Zone image', detail: `${formatPrice(PRICE_BY_KIND.zone)} · ${LIFETIME_LABEL.zone}`, paid: true },
];

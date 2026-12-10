/**
 * What a receiving page does when a data link arrives: save now, ask first, or
 * wait for a real press. The rule this encodes is that arriving is not
 * agreeing. Anybody can craft a link and mail scanners open them, so a page
 * changes something on its own only when it can show the person just asked for
 * exactly this, and asks in every other case.
 *
 * Pure and synchronous: the caller checks the grant (grant.ts) and reads the
 * rows (codec.ts, table.ts) first, then passes what it learned.
 */
import type { GrantCheck } from './grant.ts';
import type { Effect } from './manifest.ts';

export type ArrivalMode = 'auto' | 'confirm' | 'gate';

export type ArrivalWhy =
  /** A grant this site issued for this browser or account, unused and unexpired. */
  | 'granted'
  /** The site does not use grants and has chosen to trust the fragment alone. */
  | 'ungranted-allowed'
  /** The link's declared effect never changes anything. */
  | 'read-only'
  /** The link came from a channel that machines open, such as email. */
  | 'machine-opened-channel'
  /** No grant, or one that did not check out. */
  | 'no-grant'
  /** Nobody is signed in or known on this browser, so there is nowhere agreed to save. */
  | 'no-owner'
  /** Nothing in the link read cleanly. */
  | 'nothing-clean'
  /** The link replaces something the person wrote, which always takes a press. */
  | 'replaces-user-data'
  /** The link's declared effect is "confirm". */
  | 'effect-confirm'
  /** The same link was already acted on in this browser. */
  | 'already-saved';

export interface ArrivalFacts {
  /** The effect the site declares for this link in its manifest. */
  effect: Effect;
  /** Result of checkGrant, or null when the link has no grant support at all. */
  grant: GrantCheck | null;
  /** True when the site requires a good grant before it saves on arrival. Default true. */
  requireGrant?: boolean;
  /** An account or device this browser already belongs to. */
  hasOwner: boolean;
  /** Rows that read cleanly. */
  cleanRows: number;
  /** The link would replace something the person typed or edited. */
  replacesUserData?: boolean;
  /** The link was reached from email or another channel that scanners open. */
  machineOpenedChannel?: boolean;
  /** This browser already holds a receipt for this exact link. */
  alreadySaved?: boolean;
}

export interface ArrivalDecision {
  mode: ArrivalMode;
  why: ArrivalWhy;
}

/** Decide what to do with a link that just arrived. The first rule that applies wins. */
export function decideArrival(facts: ArrivalFacts): ArrivalDecision {
  if (facts.effect === 'none') return { mode: 'auto', why: 'read-only' };
  if (facts.machineOpenedChannel) return { mode: 'gate', why: 'machine-opened-channel' };
  if (facts.alreadySaved) return { mode: 'confirm', why: 'already-saved' };
  if (facts.effect === 'confirm') return { mode: 'confirm', why: 'effect-confirm' };
  if (facts.replacesUserData) return { mode: 'confirm', why: 'replaces-user-data' };
  if (!facts.hasOwner) return { mode: 'confirm', why: 'no-owner' };
  if (facts.cleanRows < 1) return { mode: 'confirm', why: 'nothing-clean' };
  if (facts.grant?.ok) return { mode: 'auto', why: 'granted' };
  if (facts.requireGrant === false) return { mode: 'auto', why: 'ungranted-allowed' };
  return { mode: 'confirm', why: 'no-grant' };
}

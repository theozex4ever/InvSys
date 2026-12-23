// Mutation recovery: when a workflow may read, submit, reconcile and unlock.
// No DOM and no imports, so `node --test` runs it without a browser. Pages keep their markup,
// wording, focus and verdicts, and draw every lock from `flow.state`.

export type Phase = 'open' | 'reading' | 'holding' | 'submitting' | 'uncertain' | 'reconciling' | 'decidable';
// `sent` is what was submitted, kept until the Uncertain outcome is decided.
export interface State<S> { phase: Phase; sent: S | null }

// Each event names the phases it is legal from and the phase it leads to.
const EVENTS = {
  read: [['open', 'holding'], 'open'], // an unheld read gives up any hold
  hold: [['open', 'holding'], 'reading'],
  held: [['reading'], 'holding'],
  release: [['reading', 'holding', 'submitting'], 'open'], // nothing is held or unknown
  submit: [['open', 'holding'], 'submitting'],
  lose: [['submitting', 'reconciling'], 'uncertain'], // the outcome is, or is still, unknown
  reconcile: [['uncertain', 'decidable'], 'reconciling'],
  reconciled: [['reconciling'], 'decidable'],
  decide: [['decidable'], 'open'],
} as const satisfies Record<string, readonly [readonly Phase[], Phase]>;
export type Event<S> = { type: 'submit'; sent: S } | { type: Exclude<keyof typeof EVENTS, 'submit'> };

// Pure. An illegal event returns the same state object.
export function transition<S>(state: State<S>, event: Event<S>): State<S> {
  const [from, phase] = EVENTS[event.type];
  if (!(from as readonly Phase[]).includes(state.phase)) return state;
  return { phase, sent: event.type === 'submit' ? event.sent : phase === 'open' ? null : state.sent };
}

// A request is in flight.
export const isBusy = ({ phase }: { phase: Phase }) => phase === 'reading' || phase === 'submitting' || phase === 'reconciling';
// There is an Uncertain outcome the operator has not decided yet.
export const isUncertain = ({ phase }: { phase: Phase }) => phase === 'uncertain' || phase === 'reconciling' || phase === 'decidable';
// Nothing may be edited, read or submitted now.
export const isLocked = (state: { phase: Phase }) => isBusy(state) || isUncertain(state);

export type ReadResult<T> = { kind: 'fresh'; value: T } | { kind: 'failed'; error: unknown } | { kind: 'dropped' } | { kind: 'locked' };
// `dropped` means nothing was sent.
export type SubmitResult<T> = { kind: 'done'; value: T } | { kind: 'rejected' | 'uncertain'; error: unknown } | { kind: 'dropped' } | { kind: 'locked' };

export interface Page<S> {
  draw: () => void;
  // Given for flows that record the operator: they send only what a held read saw under the same name.
  operator?: () => string;
  // Read current records again, keeping the draft.
  reread: () => void;
  // Say why the page is locked.
  explain: (sent: S) => void;
}

// A rejection wrote nothing. Only a coded answer proves that; anything else is an Uncertain outcome.
export function isRejection(error: unknown) {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && code !== '' && code !== 'TRANSPORT' && code !== 'INTERNAL';
}

export function recovery<S>(page: Page<S>) {
  let state: State<S> = { phase: 'open', sent: null };
  let latest = 0; // a read that is no longer the latest is dropped
  let away = false;
  let stamp: string | undefined;
  const name = () => page.operator?.().trim();
  const apply = (event: Event<S>) => {
    const next = transition(state, event);
    if (next === state) return false;
    state = next; page.draw();
    return true;
  };
  // Navigation drops reads still running and gives up any hold.
  const navigated = () => {
    ++latest;
    if (state.phase === 'holding') apply({ type: 'release' });
  };
  return {
    get state() { return state; },
    // A held read locks the page and keeps what it read for the submission that follows.
    async read<T>(run: () => Promise<T>, held = false): Promise<ReadResult<T>> {
      if (!apply({ type: held ? 'hold' : 'read' })) return { kind: 'locked' };
      const turn = ++latest;
      if (held) stamp = name();
      let result: ReadResult<T>;
      try { result = { kind: 'fresh', value: await run() }; }
      catch (error) { result = { kind: 'failed', error }; }
      const superseded = turn !== latest;
      if (!held) return superseded ? { kind: 'dropped' } : result;
      const dropped = superseded || name() !== stamp;
      apply({ type: dropped || result.kind === 'failed' ? 'release' : 'held' });
      // The operator came back while this read was running, so the page could not read then.
      if (superseded && !away) page.reread();
      return dropped ? { kind: 'dropped' } : result;
    },
    // `run` must only be the transport call: whatever it throws classifies the outcome.
    async submit<T>(sent: S, run: () => Promise<T>): Promise<SubmitResult<T>> {
      if (isLocked(state)) return { kind: 'locked' };
      if (page.operator && (state.phase !== 'holding' || name() !== stamp)) {
        apply({ type: 'release' });
        return { kind: 'dropped' };
      }
      ++latest;
      apply({ type: 'submit', sent });
      let value: T;
      try { value = await run(); }
      catch (error) {
        if (!isRejection(error)) { apply({ type: 'lose' }); return { kind: 'uncertain', error }; }
        apply({ type: 'release' }); page.reread();
        return { kind: 'rejected', error };
      }
      apply({ type: 'release' });
      return { kind: 'done', value };
    },
    // Reads authoritative records. Only a successful read allows a decision.
    async reconcile<T>(run: (sent: S) => Promise<T>): Promise<ReadResult<T>> {
      if (!apply({ type: 'reconcile' })) return { kind: 'locked' };
      let value: T;
      try { value = await run(state.sent as S); }
      catch (error) { apply({ type: 'lose' }); return { kind: 'failed', error }; }
      apply({ type: 'reconciled' });
      return { kind: 'fresh', value };
    },
    // The operator's verdict: the only way out of an Uncertain outcome.
    decide<V>(verdict: V): { verdict: V; sent: S } | null {
      const sent = state.sent as S;
      return apply({ type: 'decide' }) ? { verdict, sent } : null;
    },
    // `contextual` is an entry that asked for a particular record.
    enter(contextual = false) {
      away = false; navigated();
      if (contextual && isUncertain(state)) page.explain(state.sent as S);
    },
    leave() { away = true; navigated(); },
  };
}

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isBusy, isUncertain, recovery, transition, type Event, type Phase, type State } from '../src/mutationRecovery.ts';

const PHASES: Phase[] = ['open', 'reading', 'holding', 'submitting', 'uncertain', 'reconciling', 'decidable'];

// A transport call the test settles by hand.
function call<T = string>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  let calls = 0;
  return { run: () => { ++calls; return promise; }, resolve, reject, calls: () => calls };
}
const coded = (code: string) => Object.assign(new Error(code), { code });
const ok = () => Promise.resolve('ok');
const lost = () => Promise.reject(coded('TRANSPORT'));

function workflow({ named = true } = {}) {
  const seen = { drawn: [] as Phase[], rereads: [] as Phase[], explained: [] as string[], operator: 'Ana' };
  const flow = recovery<string>({
    draw: () => { seen.drawn.push(flow.state.phase); },
    ...(named ? { operator: () => seen.operator } : {}),
    reread: () => { seen.rereads.push(flow.state.phase); },
    explain: sent => { seen.explained.push(sent); },
  });
  return { flow, seen };
}
async function uncertain() {
  const setup = workflow({ named: false });
  await setup.flow.submit('move 3', lost);
  return setup;
}

describe('transition', () => {
  const events: [Event<string>, Partial<Record<Phase, Phase>>][] = [
    [{ type: 'read' }, { open: 'open', holding: 'open' }],
    [{ type: 'hold' }, { open: 'reading', holding: 'reading' }],
    [{ type: 'held' }, { reading: 'holding' }],
    [{ type: 'release' }, { reading: 'open', holding: 'open', submitting: 'open' }],
    [{ type: 'submit', sent: 'new' }, { open: 'submitting', holding: 'submitting' }],
    [{ type: 'lose' }, { submitting: 'uncertain', reconciling: 'uncertain' }],
    [{ type: 'reconcile' }, { uncertain: 'reconciling', decidable: 'reconciling' }],
    [{ type: 'reconciled' }, { reconciling: 'decidable' }],
    [{ type: 'decide' }, { decidable: 'open' }],
  ];
  for (const [event, legal] of events) {
    test(`${event.type} moves only from its legal phases`, () => {
      for (const phase of PHASES) {
        const state: State<string> = { phase, sent: 'earlier' };
        const next = transition(state, event);
        const expected = legal[phase];
        if (!expected) assert.equal(next, state, `${event.type} from ${phase} must change nothing`);
        else assert.equal(next.phase, expected, `${event.type} from ${phase}`);
      }
    });
  }
  test('what was sent is kept until the outcome is settled', () => {
    let state: State<string> = { phase: 'open', sent: null };
    for (const type of ['submit', 'lose', 'reconcile', 'lose', 'reconcile', 'reconciled'] as const) {
      state = transition(state, type === 'submit' ? { type, sent: 'move 3' } : { type });
      assert.equal(state.sent, 'move 3', type);
    }
    assert.deepEqual(transition(state, { type: 'decide' }), { phase: 'open', sent: null });
  });
  test('busy and uncertain phases', () => {
    assert.deepEqual(PHASES.filter(phase => isBusy({ phase })), ['reading', 'submitting', 'reconciling']);
    assert.deepEqual(PHASES.filter(phase => isUncertain({ phase })), ['uncertain', 'reconciling', 'decidable']);
  });
});

describe('read', () => {
  test('fresh and failed reads come back as data', async () => {
    const { flow } = workflow();
    assert.deepEqual(await flow.read(ok), { kind: 'fresh', value: 'ok' });
    const error = coded('NOT_FOUND');
    assert.deepEqual(await flow.read(() => Promise.reject(error)), { kind: 'failed', error });
    assert.deepEqual(await flow.read(() => { throw error; }), { kind: 'failed', error });
    assert.equal(flow.state.phase, 'open');
  });
  test('a held read locks while it runs, then holds; a failed one releases', async () => {
    const { flow, seen } = workflow();
    const review = call();
    const pending = flow.read(review.run, true);
    assert.equal(flow.state.phase, 'reading');
    review.resolve('review');
    assert.deepEqual(await pending, { kind: 'fresh', value: 'review' });
    assert.equal(flow.state.phase, 'holding');
    assert.deepEqual(seen.drawn, ['reading', 'holding']);
    assert.equal((await flow.read(() => Promise.reject(coded('VALIDATION')), true)).kind, 'failed');
    assert.equal(flow.state.phase, 'open');
  });
  test('only the latest unheld read counts', async () => {
    const { flow } = workflow();
    const first = call(), second = call();
    const older = flow.read(first.run), newer = flow.read(second.run);
    second.resolve('new'); first.reject(coded('VALIDATION'));
    assert.deepEqual(await older, { kind: 'dropped' });
    assert.deepEqual(await newer, { kind: 'fresh', value: 'new' });
  });
  test('reads are locked behind a held read, a submission and an uncertain outcome', async () => {
    const blocked = call();
    const busy = workflow();
    void busy.flow.read(call().run, true);
    for (const held of [false, true]) assert.deepEqual(await busy.flow.read(blocked.run, held), { kind: 'locked' });
    const submitting = workflow({ named: false });
    void submitting.flow.submit('x', call().run);
    assert.deepEqual(await submitting.flow.read(blocked.run), { kind: 'locked' });
    const { flow } = await uncertain();
    assert.deepEqual(await flow.read(blocked.run), { kind: 'locked' });
    assert.equal(blocked.calls(), 0);
  });
  test('leaving drops a read, and nothing is re-read while away', async () => {
    const { flow, seen } = workflow();
    for (const held of [false, true]) {
      const slow = call();
      const pending = flow.read(slow.run, held);
      flow.leave();
      slow.resolve('late');
      assert.deepEqual(await pending, { kind: 'dropped' });
      assert.equal(flow.state.phase, 'open');
    }
    assert.deepEqual(seen.rereads, []);
  });
  test('returning during a held read drops it and re-reads once it is over', async () => {
    const { flow, seen } = workflow();
    const slow = call();
    const pending = flow.read(slow.run, true);
    flow.leave(); flow.enter();
    assert.deepEqual(seen.rereads, []);
    slow.reject(coded('VALIDATION'));
    assert.deepEqual(await pending, { kind: 'dropped' });
    assert.deepEqual(seen.rereads, ['open']);
  });
  test('a held read is dropped when the operator name changes under it', async () => {
    const { flow, seen } = workflow();
    const review = call();
    const pending = flow.read(review.run, true);
    seen.operator = 'Ben';
    review.resolve('review');
    assert.deepEqual(await pending, { kind: 'dropped' });
    assert.equal(flow.state.phase, 'open');
    assert.deepEqual(seen.rereads, []);
  });
});

describe('submit', () => {
  test('success comes back as done and unlocks', async () => {
    const { flow, seen } = workflow();
    await flow.read(ok, true);
    const move = call();
    const pending = flow.submit('move 3', move.run);
    assert.deepEqual(flow.state, { phase: 'submitting', sent: 'move 3' });
    move.resolve('moved');
    assert.deepEqual(await pending, { kind: 'done', value: 'moved' });
    assert.deepEqual(flow.state, { phase: 'open', sent: null });
    assert.deepEqual(seen.rereads, []);
  });
  test('a second submission while one is in flight is not sent', async () => {
    const { flow } = workflow({ named: false });
    const first = call(), second = call();
    void flow.submit('a', first.run);
    assert.deepEqual(await flow.submit('b', second.run), { kind: 'locked' });
    assert.equal(second.calls(), 0);
    assert.equal(flow.state.sent, 'a');
  });
  for (const code of ['VALIDATION', 'STALE', 'PLAN_CHANGED', 'NOT_FOUND', 'DUPLICATE']) {
    test(`${code} is a rejection: unlocked, then re-read`, async () => {
      const { flow, seen } = workflow({ named: false });
      const error = coded(code);
      assert.deepEqual(await flow.submit('x', () => Promise.reject(error)), { kind: 'rejected', error });
      assert.equal(flow.state.phase, 'open');
      assert.deepEqual(seen.rereads, ['open']);
    });
  }
  test('a rejection re-reads even after the operator left', async () => {
    const { flow, seen } = workflow({ named: false });
    const move = call();
    const pending = flow.submit('x', move.run);
    flow.leave();
    move.reject(coded('VALIDATION'));
    assert.equal((await pending).kind, 'rejected');
    assert.equal(seen.rereads.length, 1);
  });
  const unknown: [string, unknown][] = [
    ['TRANSPORT', coded('TRANSPORT')], ['INTERNAL', coded('INTERNAL')], ['an uncoded error', new TypeError('bad response')],
    ['an empty code', coded('')], ['a numeric code', { code: 20 }], ['a thrown string', 'lost'], ['nothing', undefined],
  ];
  for (const [label, error] of unknown) {
    test(`${label} leaves the outcome uncertain`, async () => {
      const { flow, seen } = workflow({ named: false });
      assert.deepEqual(await flow.submit('x', () => Promise.reject(error)), { kind: 'uncertain', error });
      assert.deepEqual(flow.state, { phase: 'uncertain', sent: 'x' });
      assert.deepEqual(seen.rereads, []);
      const again = call();
      assert.deepEqual(await flow.submit('x', again.run), { kind: 'locked' });
      assert.equal(again.calls(), 0);
    });
  }
  test('an outcome is reported even if the operator left during the submission', async () => {
    const { flow } = workflow({ named: false });
    const move = call();
    const pending = flow.submit('x', move.run);
    flow.leave(); flow.enter();
    move.reject(coded('TRANSPORT'));
    assert.equal((await pending).kind, 'uncertain');
    assert.equal(flow.state.phase, 'uncertain');
  });
  test('nothing is sent when the operator name no longer matches the held read', async () => {
    const { flow, seen } = workflow();
    await flow.read(ok, true);
    seen.operator = 'Ben';
    const move = call();
    assert.deepEqual(await flow.submit('x', move.run), { kind: 'dropped' });
    assert.equal(move.calls(), 0);
    assert.equal(flow.state.phase, 'open');
    // Changing the name back does not revive the released review.
    seen.operator = 'Ana';
    assert.deepEqual(await flow.submit('x', move.run), { kind: 'dropped' });
    assert.equal(move.calls(), 0);
  });
  test('surrounding spaces do not change the operator', async () => {
    const { flow, seen } = workflow();
    await flow.read(ok, true);
    seen.operator = ' Ana ';
    assert.equal((await flow.submit('x', ok)).kind, 'done');
  });
  test('a named flow sends nothing without a held read, including after leaving or an unheld read', async () => {
    const { flow } = workflow();
    const move = call();
    assert.deepEqual(await flow.submit('x', move.run), { kind: 'dropped' });
    for (const release of [() => flow.leave(), () => flow.enter(), () => flow.read(ok)]) {
      await flow.read(ok, true);
      await release();
      assert.deepEqual(await flow.submit('x', move.run), { kind: 'dropped' });
    }
    assert.equal(move.calls(), 0);
  });
  test('a submission supersedes an unheld read still running', async () => {
    const { flow } = workflow({ named: false });
    const slow = call();
    const pending = flow.read(slow.run);
    await flow.submit('x', ok);
    slow.resolve('old');
    assert.deepEqual(await pending, { kind: 'dropped' });
  });
});

describe('reconcile and decide', () => {
  test('a successful read of what was sent allows a decision', async () => {
    const { flow } = await uncertain();
    const result = await flow.reconcile(sent => Promise.resolve(`records for ${sent}`));
    assert.deepEqual(result, { kind: 'fresh', value: 'records for move 3' });
    assert.equal(flow.state.phase, 'decidable');
    assert.deepEqual(flow.decide('absent'), { verdict: 'absent', sent: 'move 3' });
    assert.deepEqual(flow.state, { phase: 'open', sent: null });
    assert.equal((await flow.submit('move 3', ok)).kind, 'done');
  });
  test('a failed read keeps the lock and withdraws an earlier decision', async () => {
    const { flow } = await uncertain();
    await flow.reconcile(ok);
    const error = coded('INTERNAL');
    assert.deepEqual(await flow.reconcile(() => Promise.reject(error)), { kind: 'failed', error });
    assert.equal(flow.state.phase, 'uncertain');
    assert.equal(flow.decide('completed'), null);
    assert.equal(flow.state.phase, 'uncertain');
  });
  test('reconciliation runs once at a time and survives navigation', async () => {
    const { flow } = await uncertain();
    const records = call(), second = call();
    const pending = flow.reconcile(records.run);
    assert.deepEqual(await flow.reconcile(second.run), { kind: 'locked' });
    assert.equal(flow.decide('absent'), null);
    flow.leave(); flow.enter();
    records.resolve('audit');
    assert.deepEqual(await pending, { kind: 'fresh', value: 'audit' });
    assert.equal(flow.state.phase, 'decidable');
    assert.equal(second.calls(), 0);
  });
  test('there is nothing to reconcile or decide without an uncertain outcome', async () => {
    const { flow } = workflow();
    const records = call();
    assert.deepEqual(await flow.reconcile(records.run), { kind: 'locked' });
    await flow.read(ok, true);
    assert.deepEqual(await flow.reconcile(records.run), { kind: 'locked' });
    assert.equal(flow.decide('absent'), null);
    assert.equal(records.calls(), 0);
    assert.equal(flow.state.phase, 'holding');
  });
  test('uncertainty belongs to one workflow', async () => {
    await uncertain();
    assert.equal(workflow().flow.state.phase, 'open');
  });
});

describe('enter and leave', () => {
  test('a contextual entry while uncertain explains the lock, every time', async () => {
    const { flow, seen } = await uncertain();
    flow.enter(true); flow.leave(); flow.enter(true);
    assert.deepEqual(seen.explained, ['move 3', 'move 3']);
    await flow.reconcile(ok);
    flow.enter(true);
    assert.equal(seen.explained.length, 3);
    assert.equal(flow.state.phase, 'decidable');
  });
  test('there is nothing to explain on a plain entry or an unlocked page', async () => {
    const locked = await uncertain();
    locked.flow.enter();
    assert.deepEqual(locked.seen.explained, []);
    const open = workflow();
    open.flow.enter(true);
    assert.deepEqual(open.seen.explained, []);
  });
});

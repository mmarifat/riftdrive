import { useEffect, useRef, useState } from 'react';
import type { Model, SavedCheck } from '../model';
import { judgeConverter, judgeStart, type ConverterVerdict, type SensorTrace, type StartVolts, type TestResult } from '../obd/checks';
import { makeOf } from '../track/cars';
import { WARM_COOLANT } from '../track/trip';
import { SensorChart } from './charts';
import { fullDate, number } from './format';
import { Dialog } from './parts';
import { Fact } from './Trips';

export type CheckKind = SavedCheck['kind'];

const WATCH_MS = 60_000;
const START_MS = 90_000;
/** Fewer pairs of readings than this say nothing about a converter. */
const ENOUGH = 40;

const TITLES: Record<CheckKind, string> = {
  converter: 'Catalytic converter',
  start: 'Battery while starting',
  tests: 'The engine’s own test results',
};

/** Checks that go deeper than codes. All of them only read. */
export function Checks({ model, open, onOpen }: { model: Model; open: CheckKind | null; onOpen: (kind: CheckKind | null) => void }) {
  const { session } = model;
  const live = session?.state === 'live';
  const rows: { kind: CheckKind; about: string; missing: string | null }[] = [
    { kind: 'converter', about: 'Compares both oxygen sensors for a minute with the engine warm.', missing: live && !session.hasBothSensors ? 'This car does not report both sensors.' : null },
    { kind: 'start', about: 'Shows how far the voltage drops when you start the engine.', missing: null },
    { kind: 'tests', about: 'What the car measured in its self-tests, and how close each came to its limit.', missing: live && session.usesCan ? 'Cars from about 2008 on report these in a way the app does not read yet.' : null },
  ];
  return (
    <section>
      <h2>Checks</h2>
      <p className="soft">{live ? 'These only read from the car. They change nothing.' : 'Connect with the ignition on to run a check. They only read from the car.'}</p>
      <ul className="checks">
        {rows.map(({ kind, about, missing }) => {
          const last = model.records.checks.find((c) => c.kind === kind);
          return (
            <li key={kind}>
              <div>
                <h3>{TITLES[kind]}</h3>
                <p className="soft">{missing ?? about}</p>
                {last && (
                  <p>
                    <b>{shortResult(last)}</b> <span className="soft">{fullDate(last.at)}</span>
                  </p>
                )}
              </div>
              <button className="secondary" aria-label={`Run: ${TITLES[kind]}`} disabled={!live || missing !== null} onClick={() => onOpen(kind)}>
                Run
              </button>
            </li>
          );
        })}
      </ul>
      {open === 'converter' && <ConverterCheck model={model} onClose={() => onOpen(null)} />}
      {open === 'start' && <StartCheck model={model} onClose={() => onOpen(null)} />}
      {open === 'tests' && <EngineTests model={model} onClose={() => onOpen(null)} />}
    </section>
  );
}

const CONVERTER: Record<ConverterVerdict, { title: string; text: string }> = {
  good: {
    title: 'The converter looks fine',
    text: 'The rear sensor stayed calm while the front one kept switching, which is what a working converter does. If P0420 keeps coming back, have the exhaust checked for leaks and the rear sensor tested before buying a converter.',
  },
  worn: {
    title: 'The converter looks worn',
    text: 'The rear sensor swung nearly as often as the front one, so the exhaust gas passes through almost unchanged. A leak near the sensors can look the same, so have that checked before buying a converter.',
  },
  unclear: {
    title: 'In between',
    text: 'The rear sensor moved more than it should, but less than behind a worn-out converter. Drive for 15 minutes and repeat the check while everything is hot.',
  },
  'front-still': {
    title: 'No result this time',
    text: 'The front sensor hardly switched, so there was nothing to compare with. The engine may still be too cold. If it stays like this when hot, have the front sensor tested.',
  },
};

const START = { good: 'The battery held up well', tired: 'The battery is getting tired', weak: 'The battery is weak' } as const;

const volts = (v: number): string => `${number(v, 1)} V`;

function shortResult(check: SavedCheck): string {
  if (check.kind === 'converter') return CONVERTER[check.verdict].title;
  if (check.kind === 'start') return `${START[judgeStart(check)]}: ${volts(check.lowest)} at its lowest`;
  const failed = check.results.filter((r) => !r.passed).length;
  return failed ? `${failed} of ${check.results.length} failed` : `All ${check.results.length} passed`;
}

/** Runs one check at a time and stops it when the dialog closes. */
function useCheck<T>(work: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ running: boolean; problem: string; result: T | null }>({ running: false, problem: '', result: null });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = () => {
    abort.current?.abort();
    const mine = new AbortController();
    abort.current = mine;
    const show = (next: typeof state) => {
      if (!mine.signal.aborted) setState(next);
    };
    show({ running: true, problem: '', result: null });
    work(mine.signal).then(
      (result) => show({ running: false, problem: '', result }),
      (error: unknown) => show({ running: false, problem: error instanceof Error ? error.message : 'Something went wrong. Try again.', result: null }),
    );
  };
  return { ...state, run };
}

function Problem({ text }: { text: string }) {
  return text ? (
    <p className="problem" role="alert">
      {text}
    </p>
  ) : null;
}

function ConverterCheck({ model, onClose }: { model: Model; onClose: () => void }) {
  const [trace, setTrace] = useState<SensorTrace>({ front: [], rear: [] });
  const [endsAt, setEndsAt] = useState(0);
  const { running, problem, result, run } = useCheck(async (signal) => {
    setTrace({ front: [], rear: [] });
    setEndsAt(Date.now() + WATCH_MS);
    const done = await model.session!.watchSensors(WATCH_MS, signal, (t) => setTrace({ front: [...t.front], rear: [...t.rear] }));
    if (done.front.length < ENOUGH) throw new Error('Too few readings came through. Keep the phone close to the adapter and try again.');
    const judged = judgeConverter(done);
    if (!signal.aborted) model.keepCheck({ kind: 'converter', ...judged });
    return judged;
  });
  const rpm = model.live('rpm');
  const coolant = model.live('coolant');
  const cold = coolant !== undefined && coolant < WARM_COOLANT;
  const stopped = rpm === 0;
  return (
    <Dialog title={TITLES.converter} onClose={onClose}>
      {!running && !result && (
        <>
          <ol className="steps">
            <li>Drive for 15 minutes first, so the exhaust is hot.</li>
            <li>Park outdoors with the handbrake on and the gearbox in P, or in neutral.</li>
            <li>Tap Start, then hold the engine at about 2,500 rpm for one minute.</li>
          </ol>
          {stopped && <p className="soft">The engine is off. Start it first.</p>}
          {cold && <p className="soft">The coolant is at {Math.round(coolant)} °C, so the engine is still too cold for a fair result.</p>}
        </>
      )}
      {running && (
        <p className="check-live" role="status">
          <b>{Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))} s left</b>
          <span>{rpm === undefined ? '–' : number(Math.round(rpm / 50) * 50)} rpm, aim for 2,500</span>
        </p>
      )}
      {trace.front.length > 1 && <SensorChart trace={trace} />}
      <Problem text={problem} />
      {result && (
        <>
          <h3>{CONVERTER[result.verdict].title}</h3>
          <p>{CONVERTER[result.verdict].text}</p>
          <p className="soft">
            In that minute the front sensor switched {result.frontSwitches} times and the rear one {result.rearSwitches} times. This is a good hint, not a workshop measurement.
          </p>
        </>
      )}
      <div className="actions">
        {!running && (
          <button className="primary" disabled={stopped} onClick={run}>
            {result || problem ? 'Run again' : 'Start'}
          </button>
        )}
        <button className="secondary" onClick={onClose}>
          {running ? 'Stop' : 'Close'}
        </button>
      </div>
    </Dialog>
  );
}

function StartCheck({ model, onClose }: { model: Model; onClose: () => void }) {
  const [ready, setReady] = useState(false);
  const { running, problem, result, run } = useCheck(async (signal): Promise<StartVolts> => {
    setReady(false);
    const done = await model.session!.watchStart(START_MS, signal, () => setReady(true));
    if (!done) throw new Error('The engine was not started in time, so there is nothing to show. Try again.');
    if (!signal.aborted) model.keepCheck({ kind: 'start', ...done });
    return done;
  });
  const now = model.live('volts');
  return (
    <Dialog title={TITLES.start} onClose={onClose}>
      {!running && !result && (
        <ol className="steps">
          <li>Leave the engine off for a few hours, or overnight, for the fairest result.</li>
          <li>Turn the ignition on without starting. Switch off the lights and the fan.</li>
          <li>Tap Begin, and start the engine when the app tells you to.</li>
        </ol>
      )}
      {running && (
        <p className="check-live" role="status">
          <b>{ready ? 'Start the engine now' : 'Measuring the battery at rest'}</b>
          <span>{now === undefined ? '–' : volts(now)}</span>
        </p>
      )}
      <Problem text={problem} />
      {result && (
        <>
          <h3>{START[judgeStart(result)]}</h3>
          <dl className="tiles figures">
            <Fact label="Before starting" value={volts(result.rest)} />
            <Fact label="Lowest while starting" value={volts(result.lowest)} />
            <Fact label="Engine running" value={volts(result.charging)} />
          </dl>
          <p>
            {judgeStart(result) === 'good'
              ? 'A healthy battery stays above 9.6 V while the starter turns.'
              : 'A healthy battery stays above 9.6 V while the starter turns. Charge it fully and repeat this. If it drops as far again, have the battery tested.'}
            {result.rest < 12.2 && ' It was also only partly charged before the start.'}
          </p>
          <p className="soft">
            Measured at the diagnostic plug, which reads a little lower than the battery itself. Cold weather lowers it too. Many cars, Hondas among them, charge at only about 12.5 V when little is switched on, so a low last figure is not a fault by itself.
          </p>
        </>
      )}
      <div className="actions">
        {!running && (
          <button className="primary" onClick={run}>
            {result || problem ? 'Run again' : 'Begin'}
          </button>
        )}
        <button className="secondary" onClick={onClose}>
          {running ? 'Stop' : 'Close'}
        </button>
      </div>
    </Dialog>
  );
}

function EngineTests({ model, onClose }: { model: Model; onClose: () => void }) {
  const { running, problem, result, run } = useCheck(async (signal): Promise<TestResult[]> => {
    const results = await model.session!.readTests();
    if (results.length > 0 && !signal.aborted) model.keepCheck({ kind: 'tests', results });
    return results;
  });
  // Opening the dialog is the request; asking for a second tap would add nothing.
  const begin = useRef(run);
  useEffect(() => begin.current(), []);
  const failed = result?.filter((r) => !r.passed).length ?? 0;
  const isHonda = makeOf(model.car) === 'Honda';
  return (
    <Dialog title={TITLES.tests} onClose={onClose}>
      {running && <p role="status">Asking the engine computer. This takes a few seconds.</p>}
      <Problem text={problem} />
      {result && result.length === 0 && <p>The car has no results to share right now. Clearing codes erases them, and they fill up again over a few days of driving.</p>}
      {result && result.length > 0 && (
        <>
          <h3>{failed ? `${failed} of ${result.length} failed` : `All ${result.length} passed`}</h3>
          <ul className="tests">
            {result.map((r) => (
              <Test key={`${r.test}-${r.part}-${r.kind}`} result={r} />
            ))}
          </ul>
          <p className="soft">
            Cars of this age number their tests without naming them, and each maker uses its own numbers and units. The workshop manual lists what each one is.
            {isHonda && ' On some older Hondas, tests 5 and 6 are the catalytic converter.'} When a result equals its limit exactly, the car only tells you pass or fail.
          </p>
        </>
      )}
      <div className="actions">
        <button className="primary" disabled={running} onClick={run}>
          Read again
        </button>
        <button className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

function Test({ result: { test, part, value, limit, kind, passed } }: { result: TestResult }) {
  // How much of the allowed room is used up. A full bar is at its limit.
  const used = kind === 'min' ? limit / Math.max(value, 1) : value / Math.max(limit, 1);
  return (
    <li data-failed={!passed || undefined}>
      <b>
        Test {test}, part {part}
      </b>
      <b className="test-verdict">{passed ? 'Passed' : 'Failed'}</b>
      <span className="soft">
        {number(value)}, {kind === 'min' ? 'must be at least' : 'must be at most'} {number(limit)}
      </span>
      {value !== limit && (
        <i aria-hidden="true">
          <i style={{ width: `${Math.min(used, 1) * 100}%` }} />
        </i>
      )}
    </li>
  );
}

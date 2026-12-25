import { useState } from 'react';
import type { Clearing, Model, SavedScan } from '../model';
import { describeDtc, URGENCY_TEXT } from '../obd/dtc';
import { PID_BY_KEY } from '../obd/pids';
import { hasName, makeOf, type Car } from '../track/cars';
import { isPartial, type Mark } from '../track/handled';
import { Checks, type CheckKind } from './Checks';
import { useModel } from './context';
import { clock, fullDate, reading } from './format';
import { Dialog, Empty, Icon } from './parts';
import { Fact } from './Trips';

export function Codes({ onConnect }: { onConnect: () => void }) {
  const model = useModel();
  const [busy, setBusy] = useState<'read' | 'clear' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState('');
  const [openScan, setOpenScan] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckKind | null>(null);

  const live = model.session?.state === 'live';
  const { scans } = model.records;
  const scan = scans.find((s) => s.id === openScan) ?? scans[0];

  const run = async (kind: 'read' | 'clear') => {
    setConfirming(false);
    setBusy(kind);
    setProblem('');
    setOpenScan(null);
    try {
      await (kind === 'read' ? model.readCodes() : model.clearCodes());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      {model.clearing ? (
        <ClearingSteps model={model} clearing={model.clearing} isReading={busy === 'read'} onRead={() => void run('read')} />
      ) : (
        <div className="actions">
          {live ? (
            <>
              <button className="primary" disabled={busy !== null} onClick={() => void run('read')}>
                {busy === 'read' ? 'Reading codes' : 'Read codes'}
              </button>
              <button className="secondary" disabled={busy !== null} onClick={() => setConfirming(true)}>
                {busy === 'clear' ? 'Clearing codes' : 'Clear codes'}
              </button>
            </>
          ) : (
            <p className="soft">
              {model.isLinked ? 'Turn the ignition on to read codes.' : model.session ? 'Looking for the adapter. You can read codes once it is connected.' : 'Connect to read codes.'}{' '}
              {!model.session && (
                <button className="primary" onClick={onConnect}>
                  Connect
                </button>
              )}
            </p>
          )}
        </div>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {scan ? (
        <ScanResult model={model} scan={scan} onCheck={live && !model.clearing && model.session?.hasBothSensors ? () => setCheck('converter') : undefined} />
      ) : (
        <Empty title="No scans yet">
          <p>Reading takes a few seconds and changes nothing on the car. Every scan is kept here.</p>
        </Empty>
      )}
      {!model.clearing && <Checks model={model} open={check} onOpen={setCheck} />}
      {scans.length > 1 && (
        <section>
          <h2>Earlier scans</h2>
          <ul className="rows">
            {scans.slice(0, 20).map((s) => (
              <li key={s.id}>
                <button aria-pressed={s.id === scan?.id} onClick={() => setOpenScan(s.id)}>
                  <span>
                    {fullDate(s.at)}, {clock(s.at)}
                  </span>
                  <span className="soft">{s.kind === 'cleared' ? `After clearing: ${summary(s, model.car)}` : summary(s, model.car)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="soft footnote">
        This reads the engine computer, which also reports most gearbox faults. ABS, airbag and power steering faults need a scanner made for {makeOf(model.car) ?? 'your make of car'}.
      </p>
      {confirming && (
        <Dialog title="Clear the fault codes?" onClose={() => setConfirming(false)}>
          <p>This clears every code at once and turns the warning light off. If the cause is still there, the code comes back.</p>
          <ul className="plain">
            <li>The engine has to be off, with the ignition on. The app shows you what to do with the key and waits for you.</li>
            {scans[0] && (scans[0].own?.only.length || isPartial(scans[0], model.car)) && <li>Faults that only the engine computer’s own memory lists may stay.</li>}
            <li>The snapshot saved with the fault is erased from the car. This app keeps a copy.</li>
            <li>The car repeats its self-tests over the next few days of driving. Do not clear just before an inspection.</li>
          </ul>
          <div className="actions">
            <button className="primary" onClick={() => void run('clear')}>
              Clear codes
            </button>
            <button className="secondary" onClick={() => setConfirming(false)}>
              Keep them
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Turning the key cuts the connection for a while, so the steps stay up and the app carries on by itself. */
function ClearingSteps({ model, clearing, isReading, onRead }: { model: Model; clearing: Clearing; isReading: boolean; onRead: () => void }) {
  const { busy, failed, sent } = clearing;
  const live = model.session?.state === 'live';
  const rpm = live ? model.live('rpm') : undefined;
  const running = rpm !== undefined && rpm > 0;
  const step = clearing.busy || rpm === 0 ? 2 : running ? 0 : 1;
  const steps = [
    'Turn the key back one step, so the engine stops.',
    'Turn it forward until the dashboard lights come on. Do not start the engine.',
    'Leave the key there. The app connects again and clears the codes by itself.',
  ];
  return (
    <section className="clearing">
      <h2>{busy ? 'Clearing the codes' : sent === 'confirmed' ? 'Cleared, but not checked yet' : sent ? 'Not sure it cleared' : failed ? 'Not cleared' : 'Ready to clear'}</h2>
      {clearing.problem && (
        <p className="problem" role="alert">
          {clearing.problem}
        </p>
      )}
      {!clearing.failed && (
        <ol className="steps">
          {steps.map((text, i) => (
            <li key={text} aria-current={i === step ? 'step' : undefined}>
              {text}
            </li>
          ))}
        </ol>
      )}
      <div className="actions">
        {sent && (
          <button className="primary" disabled={!live || isReading} onClick={onRead}>
            {isReading ? 'Reading codes' : 'Read codes'}
          </button>
        )}
        {failed && !sent && (
          <button className="primary" onClick={() => void model.tryClearing()}>
            Try again
          </button>
        )}
        {running && !clearing.failed && (
          <button className="secondary" disabled={clearing.busy} onClick={() => void model.tryClearing(true)}>
            Try with the engine running
          </button>
        )}
        <button className="quiet" disabled={clearing.busy} onClick={() => model.stopClearing()}>
          {sent ? 'Close' : 'Stop'}
        </button>
      </div>
      {sent && <p className="soft">{live ? 'Read the codes to see what is left.' : 'Turn the ignition on, then read the codes to see what is left.'}</p>}
      {running && !clearing.failed && <p className="soft">Some cars also clear with the engine running, while parked. If yours does not, nothing changes.</p>}
    </section>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summary(scan: SavedScan, car: Car): string {
  if (scan.stored.length > 0) return scan.stored.join(', ');
  if (scan.missing) return `${plural(scan.missing, 'code')} not listed`;
  return scan.pending?.length ? `no stored codes, ${plural(scan.pending.length, 'pending code')}` : isPartial(scan, car) ? 'no standard codes' : 'no codes';
}

function verdict(open: number, handled: number, partial: boolean): string {
  if (open > 0) return `${plural(open, 'fault code')} ${handled > 0 ? 'left to deal with' : 'stored'}`;
  if (handled > 0) return partial ? 'Standard codes dealt with' : 'All fault codes dealt with';
  return partial ? 'No standard fault codes' : 'No fault codes stored';
}

function ScanResult({ model, scan, onCheck }: { model: Model; scan: SavedScan; onCheck?: () => void }) {
  const { stored, pending, status, freeze, own } = scan;
  const make = makeOf(model.car);
  // An empty standard list is no all-clear while the car keeps its own list to itself.
  const partial = isPartial(scan, model.car) || !!scan.missing;
  const earlier = isPartial(scan, model.car) && scan.id === model.records.scans[0]?.id ? model.records.scans.find((s) => s.own?.answered) : undefined;
  const unchecked = earlier?.stored.filter((code) => earlier.own!.only.includes(code) && !stored.includes(code)) ?? [];
  const isOwn = (code: string) => own?.only.includes(code);
  const outlasting = (scan.permanent ?? []).filter((code) => !stored.includes(code));
  const onlyPending = (pending ?? []).filter((code) => !stored.includes(code));
  const waiting = status?.monitors.filter((m) => !m.ready) ?? [];
  // Older scans show what the car said that day, so marks belong to the latest one only.
  const isLatest = scan.id === model.records.scans[0]?.id;
  const open = isLatest ? model.openCodes : stored;
  const handled = stored.filter((code) => !open.includes(code));
  const markOn = (code: string) => (isLatest ? model.markOn(code) : null);
  return (
    <>
      <header className="verdict" data-good={(open.length === 0 && !partial) || undefined} data-partial={(open.length === 0 && partial) || undefined}>
        <Icon name={open.length || scan.missing ? 'warning' : 'check'} size={40} />
        <div>
          <h1>{!open.length && scan.missing ? 'The car did not list all its codes' : verdict(open.length, handled.length, partial)}</h1>
          <p className="soft">
            {scan.kind === 'cleared' ? 'Checked after clearing, ' : 'Read '}
            {fullDate(scan.at)} at {clock(scan.at)}.
            {status && (status.lampOn ? ' The engine warning light is on.' : ' The engine warning light is off.')}
          </p>
        </div>
      </header>
      <dl className="tiles figures">
        <Fact label="Warning light" value={status ? (status.lampOn ? 'On' : 'Off') : 'Not reported'} />
        <Fact label="Stored faults" value={String(stored.length)} />
        <Fact label="Developing faults" value={pending ? String(onlyPending.length) : 'Not reported'} />
        {status && status.monitors.length > 0 && <Fact label="Self-tests finished" value={`${status.monitors.length - waiting.length} of ${status.monitors.length}`} />}
      </dl>
      {!!scan.missing && <p className="problem">The car counts {plural(scan.missing, 'more stored fault')} than it listed. Read the codes again.</p>}
      {own?.answered && stored.length === 0 && onlyPending.length === 0 && <p className="soft">The engine computer’s own memory was read too, and holds no faults.</p>}
      {isPartial(scan, model.car) && (
        <p className="soft">
          {own
            ? `The app could not read the engine computer’s own memory this time. ${make ?? 'The maker'} can keep faults there that leave the warning light off. If the dashboard shows a fault that is not listed here, read the codes again. If that changes nothing, a scanner made for ${make ?? 'your make of car'} can read it.`
            : 'This scan covers only the standard fault list. Read the codes again to ask for the engine computer’s own memory too.'}
        </p>
      )}
      {earlier && unchecked.length > 0 && (
        <p className="problem">
          On {fullDate(earlier.at)} that memory listed {unchecked.join(', ')}. This scan could not check whether {unchecked.length === 1 ? 'it is' : 'they are'} still there.
        </p>
      )}
      {open.map((code) => (
        <CodeCard key={code} code={code} car={model.car} isOwn={isOwn(code)} mark={markOn(code)} onHandled={isLatest ? () => model.setHandled(code, true) : undefined} onCheck={CONVERTER_CODES.test(code) ? onCheck : undefined} />
      ))}
      {freeze && freeze.values.length > 0 && (
        <section>
          <h2>When {freeze.code} appeared</h2>
          <dl className="facts">
            {freeze.values.map(({ key, value }) => {
              const definition = PID_BY_KEY.get(key)!;
              const shown = reading(definition, value, model.settings);
              return (
                <div key={key}>
                  <dt>{definition.label}</dt>
                  <dd>
                    {shown.text} {shown.unit}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}
      {onlyPending.length > 0 && (
        <section>
          <h2>Pending</h2>
          <p className="soft">Seen once, but not often enough to turn the light on. They clear themselves or become stored codes.</p>
          {onlyPending.map((code) => (
            <CodeCard key={code} code={code} car={model.car} isOwn={isOwn(code)} mark={markOn(code)} />
          ))}
        </section>
      )}
      {outlasting.length > 0 && (
        <section>
          <h2>Cleared, repair not proven yet</h2>
          <p className="soft">The car drops these by itself once its own tests pass. Clearing does not remove them.</p>
          {outlasting.map((code) => (
            <CodeCard key={code} code={code} car={model.car} mark={null} />
          ))}
        </section>
      )}
      {handled.length > 0 && (
        <section>
          <h2>Dealt with</h2>
          <p className="soft">The car keeps these until you clear all its codes. If it reports one again, it moves back up.{handled.some(isOwn) && ' Clearing may not reach those in the engine computer’s own memory.'}</p>
          <ul className="handled">
            {handled.map((code) => (
              <li key={code}>
                <div>
                  <strong>{code}</strong> {describeDtc(code, makeOf(model.car)).title}
                  <p className="soft">Marked {fullDate(markOn(code)!.at)}</p>
                </div>
                <button className="secondary" aria-label={`Undo: ${code} dealt with`} onClick={() => model.setHandled(code, false)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {status && status.monitors.length > 0 && (
        <section>
          <h2>Self-tests</h2>
          <p className="soft">
            {waiting.length === 0
              ? 'All finished. The car has checked its own emissions systems.'
              : `${waiting.length} of ${status.monitors.length} not finished yet. They complete during normal driving.`}
          </p>
          <ul className="monitors">
            {status.monitors.map((m) => (
              <li key={m.name} data-ready={m.ready || undefined}>
                <span>{m.name}</span>
                <span>{m.ready ? 'Finished' : 'Not yet'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Converter less effective than it should be, on either side of the engine. */
const CONVERTER_CODES = /^P04[23][0-4]$/;

function CodeCard({ code, car, isOwn, mark, onHandled, onCheck }: { code: string; car: Car; isOwn?: boolean; mark: Mark | null; onHandled?: () => void; onCheck?: () => void }) {
  const make = makeOf(car);
  const info = describeDtc(code, make);
  return (
    <article className="code" data-urgency={info.urgency}>
      <h3>
        <span className="code-id">{code}</span>
        {info.title}
      </h3>
      {mark?.returned && <p>You marked this as dealt with on {fullDate(mark.at)}, but the car has reported it again.</p>}
      {info.urgency && <p className="urgency">{URGENCY_TEXT[info.urgency]}</p>}
      {info.checks && (
        <>
          <p className="soft">Check, in this order:</p>
          <ol>
            {info.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ol>
        </>
      )}
      {isOwn && <p className="soft">Found in the memory of one of the car’s computers. The standard list of stored faults leaves it out, so a basic scanner may not show it, and clearing the codes may not remove it.</p>}
      {info.known && info.makerSpecific && <p className="soft">{make}’s own code. Confirm its meaning in the workshop manual before buying parts.</p>}
      {!info.known && (
        <p className="soft">
          {make || !info.makerSpecific
            ? `Look this code up together with ${hasName(car) ? car.name : 'your car’s make and model'}.`
            : 'Its meaning depends on the make. Name this car under Setup, including the make.'}
        </p>
      )}
      {(onHandled || onCheck) && (
        <div className="actions">
          {onCheck && (
            <button className="secondary" onClick={onCheck}>
              Check the converter
            </button>
          )}
          {onHandled && (
            <button className="secondary" onClick={onHandled}>
              Mark as dealt with
            </button>
          )}
        </div>
      )}
    </article>
  );
}

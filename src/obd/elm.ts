/** Talks to an ELM327-compatible adapter: one command out, one reply back, ending in ">". */

export type ObdErrorCode =
  | 'no-data' // the car answered nothing to this request
  | 'no-ecu' // the adapter cannot reach the engine computer (ignition off, usually)
  | 'timeout' // the adapter itself went quiet
  | 'unknown-command' // the adapter replied "?"
  | 'refused' // the car answered "no" (7F)
  | 'engine-running' // must be off, or the car standing still, for this
  | 'bus' // garbled or interrupted reply
  | 'unconfirmed' // a clear went out, and nothing shows whether it worked
  | 'unread' // a clear worked, but the codes could not be read afterwards
  | 'disconnected';

export class ObdError extends Error {
  constructor(
    readonly code: ObdErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ObdError';
  }
}

export interface Transport {
  readonly label: string;
  onData: (text: string) => void;
  onClose: () => void;
  connect(): Promise<void>;
  write(text: string): Promise<void>;
  disconnect(): Promise<void>;
}

export type LogDirection = 'sent' | 'received' | 'note';
export type Log = (direction: LogDirection, text: string) => void;

interface Waiter {
  resolve: (raw: string) => void;
  reject: (error: ObdError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class ElmLink {
  private buffer = '';
  private waiter: Waiter | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private needsResync = false;
  closed = false;

  constructor(
    private readonly transport: Transport,
    private readonly log: Log = () => {},
  ) {
    transport.onData = (text) => this.receive(text);
    transport.onClose = () => this.close();
  }

  /** Sends one command and resolves with everything the adapter said before its prompt. */
  send(command: string, timeoutMs = 3000): Promise<string> {
    const run = async () => {
      if (this.needsResync) await this.resync();
      return this.exchange(command, timeoutMs);
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  private exchange(command: string, timeoutMs: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (this.closed) {
        reject(new ObdError('disconnected', 'The adapter is disconnected.'));
        return;
      }
      this.buffer = '';
      const timer = setTimeout(() => {
        this.waiter = null;
        this.needsResync = true;
        this.log('note', `No reply to ${command} after ${timeoutMs} ms`);
        reject(new ObdError('timeout', `The adapter did not reply to ${command}.`));
      }, timeoutMs);
      this.waiter = { resolve, reject, timer };
      this.log('sent', command);
      this.transport.write(`${command}\r`).catch((error: unknown) => {
        this.settle((w) => w.reject(new ObdError('disconnected', messageOf(error))));
      });
    });
  }

  /**
   * After a timeout the adapter may still be working, and its late answer would be
   * mistaken for the reply to the next command. Any character interrupts it; a space is
   * ignored when it is idle (a bare carriage return would repeat the last command).
   */
  private async resync(): Promise<void> {
    if (this.closed) return;
    try {
      await this.transport.write(' ');
    } catch {
      return; // the next exchange reports the broken connection
    }
    await sleep(350);
    this.buffer = '';
    this.needsResync = false;
  }

  private receive(text: string): void {
    // The ELM327 can insert stray NUL bytes, which its datasheet says to ignore.
    this.buffer += text.replace(/\0/g, '');
    const end = this.buffer.indexOf('>');
    if (end < 0) return;
    const reply = this.buffer.slice(0, end);
    this.buffer = this.buffer.slice(end + 1);
    if (!this.waiter) return;
    this.log('received', cleanLines(reply, false).join(' | '));
    this.settle((w) => w.resolve(reply));
  }

  private settle(action: (waiter: Waiter) => void): void {
    const waiter = this.waiter;
    if (!waiter) return;
    this.waiter = null;
    clearTimeout(waiter.timer);
    action(waiter);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.log('note', 'Adapter disconnected');
    this.settle((w) => w.reject(new ObdError('disconnected', 'The adapter disconnected.')));
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'Unknown error';
}

export function cleanLines(raw: string, squeeze = true): string[] {
  return raw
    .toUpperCase()
    .split(/[\r\n]+/)
    .map((line) => (squeeze ? line.replace(/\s+/g, '') : line.trim()))
    .filter(Boolean);
}

const LINK_FAULTS =
  /STOPPED|BUSBUSY|BUSERROR|CANERROR|DATAERROR|RXERROR|BUFFERFULL|FBERROR|LVRESET|LPALERT|ACTALERT|ERR\d\d/;

/** Turns a raw reply into byte lines, or throws an ObdError saying what went wrong. */
export function parseReply(raw: string, command: string): number[][] {
  const lines: number[][] = [];
  const long: { length: number; bytes: number[]; next: number }[] = [];

  for (let line of cleanLines(raw)) {
    if (line === command.toUpperCase().replace(/\s+/g, '')) continue; // echo
    if (line === '?') throw new ObdError('unknown-command', `The adapter does not know ${command}.`);
    if (line.includes('UNABLETOCONNECT') || /BUSINIT.*ERROR/.test(line)) {
      throw new ObdError('no-ecu', 'The adapter cannot reach the engine computer.');
    }
    if (line.includes('NODATA')) throw new ObdError('no-data', 'The car did not answer.');
    if (LINK_FAULTS.test(line)) throw new ObdError('bus', `Interrupted reply (${line}).`);

    line = line.replace(/^SEARCHING\.*/, '').replace(/^BUSINIT:?\.*(OK)?/, '');
    if (!line) continue;

    // CAN cars split long replies: a length line, then numbered pieces.
    if (/^[0-9A-F]{3}$/.test(line)) {
      long.push({ length: parseInt(line, 16), bytes: [], next: 0 });
      continue;
    }
    const piece = /^([0-9A-F]):([0-9A-F]+)$/.exec(line);
    if (piece && long.length) {
      const open = long.filter((r) => r.next % 16 === parseInt(piece[1]!, 16) && r.bytes.length < r.length);
      // Pieces do not say whose they are, so a guess could turn into a code the car never reported.
      if (open.length !== 1) throw new ObdError('bus', open.length ? 'Two units answered at once.' : 'Part of the reply is missing.');
      const reply = open[0]!;
      reply.bytes.push(...toBytes(piece[2]!));
      reply.next++;
      // Every piece but the last is full. A shorter one would let filler pass for data further on.
      if (reply.bytes.length < reply.length && reply.bytes.length !== reply.next * 7 - 1) throw new ObdError('bus', 'Part of the reply is missing.');
      continue;
    }
    if (/^([0-9A-F]{2})+$/.test(line)) lines.push(toBytes(line));
  }

  if (long.some((reply) => reply.bytes.length < reply.length)) throw new ObdError('bus', 'Part of the reply is missing.');
  lines.push(...long.map((reply) => reply.bytes.slice(0, reply.length)));
  if (lines.length === 0) throw new ObdError('bus', 'The reply could not be read.');
  if (lines.every((line) => line[0] === 0x7f)) {
    throw new ObdError('refused', 'The car refused this request.');
  }
  return lines;
}

function toBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  return bytes;
}

export const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** Data bytes of each line that really answers `mode` (and `pid`), so a stray reply is never misread. */
export function answersTo(lines: number[][], mode: number, pid?: number): number[][] {
  const matching = lines.filter(
    (line) => line[0] === 0x40 + mode && (pid === undefined || line[1] === pid),
  );
  if (matching.length === 0) throw new ObdError('bus', 'The reply belongs to another request.');
  return matching.map((line) => line.slice(pid === undefined ? 1 : 2));
}

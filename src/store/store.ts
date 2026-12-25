import type { Backend } from './backend';

/**
 * JSON documents with a spare copy. A head unit loses power the moment the ignition goes off, which can
 * leave a half-written file, so the spare is completed first and used whenever the main copy is damaged.
 */
export class Store {
  private queue: Promise<unknown> = Promise.resolve();
  onError: (error: unknown) => void = () => {};

  constructor(private readonly backend: Backend) {}

  async load<T>(key: string): Promise<T | null> {
    for (const name of [key, `${key}.spare`]) {
      const text = await this.backend.read(name);
      if (!text) continue;
      try {
        return JSON.parse(text) as T;
      } catch {
        // damaged: fall through to the spare
      }
    }
    return null;
  }

  save(key: string, value: unknown): Promise<void> {
    const text = JSON.stringify(value);
    return this.enqueue(async () => {
      await this.backend.write(`${key}.spare`, text);
      await this.backend.write(key, text);
    });
  }

  remove(key: string): Promise<void> {
    return this.enqueue(async () => {
      await this.backend.remove(key);
      await this.backend.remove(`${key}.spare`);
    });
  }

  /** Removes every document, after anything still being saved. */
  clear(): Promise<void> {
    return this.enqueue(() => this.backend.clear());
  }

  /** Resolves once everything asked for so far is on the device. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private enqueue(action: () => Promise<void>): Promise<void> {
    const result = this.queue.then(action);
    this.queue = result.catch((error: unknown) => this.onError(error));
    return result.catch(() => {});
  }
}

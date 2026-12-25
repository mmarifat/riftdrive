import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { forgetShared } from './files';

export interface Backend {
  read(key: string): Promise<string | null>;
  write(key: string, text: string): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryBackend implements Backend {
  private readonly data = new Map<string, string>();
  read = async (key: string) => this.data.get(key) ?? null;
  write = async (key: string, text: string) => void this.data.set(key, text);
  remove = async (key: string) => void this.data.delete(key);
  clear = async () => this.data.clear();
}

/** Both keep the app's first name in their path, so records from its earliest builds carry over. */
class IndexedDbBackend implements Backend {
  private readonly db = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jazz-dash', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('documents');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const transaction = (await this.db).transaction('documents', mode);
    const request = action(transaction.objectStore('documents'));
    return new Promise<T>((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  read = async (key: string) => ((await this.run('readonly', (s) => s.get(key))) as string | undefined) ?? null;
  write = async (key: string, text: string) => void (await this.run('readwrite', (s) => s.put(text, key)));
  remove = async (key: string) => void (await this.run('readwrite', (s) => s.delete(key)));
  clear = async () => void (await this.run('readwrite', (s) => s.clear()));
}

/** Plain files in the app's private folder. */
class FileBackend implements Backend {
  private path = (key: string) => `jazz-dash/${key}.json`;

  async read(key: string): Promise<string | null> {
    try {
      const file = await Filesystem.readFile({ path: this.path(key), directory: Directory.Data, encoding: Encoding.UTF8 });
      return file.data as string;
    } catch {
      return null;
    }
  }

  async write(key: string, text: string): Promise<void> {
    await Filesystem.writeFile({
      path: this.path(key),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      data: text,
      recursive: true,
    });
  }

  async remove(key: string): Promise<void> {
    await Filesystem.deleteFile({ path: this.path(key), directory: Directory.Data }).catch(() => {});
  }

  async clear(): Promise<void> {
    await Filesystem.rmdir({ path: 'jazz-dash', directory: Directory.Data, recursive: true });
    await forgetShared();
  }
}

export function deviceBackend(): Backend {
  return Capacitor.isNativePlatform() ? new FileBackend() : new IndexedDbBackend();
}

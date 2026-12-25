import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const SHARED = /^(riftdrive|car-dash|jazz-dash|trip)-.*\.(json|csv|txt)$/;

/** Removes the copies made for sharing. A backup holds the car's VIN. */
export async function forgetShared(): Promise<void> {
  const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
  for (const { name } of files) {
    if (SHARED.test(name)) await Filesystem.deleteFile({ path: name, directory: Directory.Cache });
  }
}

/** Hands a file to the person. Resolves with a sentence saying where it went. */
export async function saveFile(name: string, text: string, type: string): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return `Saved ${name} to your downloads.`;
  }
  const file = { path: name, data: text, encoding: Encoding.UTF8 };
  if (Capacitor.getPlatform() === 'android') {
    // Head units rarely have anything to share to, so put it where a file manager can find it.
    try {
      await Filesystem.writeFile({ ...file, directory: Directory.Documents });
      return `Saved ${name} in the Documents folder.`;
    } catch {
      // no access to Documents: offer sharing instead
    }
  }
  await forgetShared().catch(() => {});
  const { uri } = await Filesystem.writeFile({ ...file, directory: Directory.Cache });
  try {
    await Share.share({ files: [uri] });
  } finally {
    // An iPhone is done with the file by now. Android may still be reading it, so there it goes before the next one.
    if (Capacitor.getPlatform() === 'ios') await forgetShared().catch(() => {});
  }
  return `Shared ${name}.`;
}

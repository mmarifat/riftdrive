// Offers release/riftdrive.apk to a head unit's browser over the local network.
// It serves that one file and a page linking to it, and stops after 30 minutes.
//   bun run share-apk            anyone on the same Wi-Fi
//   bun run share-apk --local    this Mac only
import { networkInterfaces } from 'node:os';

const PORT = 8080;
const MINUTES = 30;
const local = process.argv.includes('--local');
const apk = Bun.file(new URL('../release/riftdrive.apk', import.meta.url));

if (!(await apk.exists())) {
  console.error('release/riftdrive.apk is missing. Build it with: bun run apk');
  process.exit(1);
}

// Named after the time it was built, so an earlier download is not opened by mistake.
const built = new Date(apk.lastModified);
const name = `riftdrive-${String(built.getHours()).padStart(2, '0')}${String(built.getMinutes()).padStart(2, '0')}.apk`;

const page = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>RiftDrive</title>
<style>
  body { font: 24px sans-serif; margin: 40px; background: #080706; color: #f7f1ea; }
  a { display: inline-block; padding: 24px 36px; border-radius: 40px; background: #ffb57e; color: #080706; font-weight: bold; text-decoration: none; }
</style>
<h1>RiftDrive</h1>
<p><a href="/${name}">Download the app</a></p>
<p>When it finishes, open ${name} and tap Install.</p>
</html>`;

// Wi-Fi and Ethernet only (en0, en1 and so on), so the page is never offered over a VPN.
const addresses = local
  ? ['127.0.0.1']
  : Object.entries(networkInterfaces())
      .filter(([name]) => /^en\d+$/.test(name))
      .flatMap(([, found]) => found)
      .filter((a) => a.family === 'IPv4' && !a.address.startsWith('169.254.'))
      .map((a) => a.address);

if (!addresses.length) {
  console.error('This Mac is not on a Wi-Fi network. Join the one the head unit uses, then try again.');
  process.exit(1);
}

const answer = (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === '/') {
    // Head units often claim a newer Android than they run. The build name in here gives the real one away.
    console.log(`${new Date().toLocaleTimeString()} the page was opened by ${request.headers.get('user-agent')}`);
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (pathname !== `/${name}`) return new Response('Not found', { status: 404 });
  console.log(`${new Date().toLocaleTimeString()} the app is being downloaded`);
  return new Response(apk, {
    headers: {
      'content-type': 'application/vnd.android.package-archive',
      'content-disposition': `attachment; filename="${name}"`,
    },
  });
};

for (const hostname of addresses) Bun.serve({ port: PORT, hostname, fetch: answer });

console.log("Open this in the head unit's browser:");
for (const address of addresses) console.log(`  http://${address}:${PORT}`);
console.log(`It stops by itself after ${MINUTES} minutes.`);
setTimeout(() => process.exit(0), MINUTES * 60_000);

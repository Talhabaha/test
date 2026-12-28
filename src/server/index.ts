import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createGameServer } from './gameServer.ts';

const { values } = parseArgs({ options: { 'start-at': { type: 'string' }, port: { type: 'string' } } });
const startAt = Number(values['start-at'] ?? 0);
const port = Number(values.port ?? process.env.PORT ?? 2567);
if (!Number.isFinite(startAt) || startAt < 0 || !Number.isInteger(port)) {
  console.error('Kullanım: --start-at=<saniye> --port=<port>');
  process.exit(1);
}

const clientDir = fileURLToPath(new URL('../../dist', import.meta.url));
await createGameServer({ clientDir: existsSync(clientDir) ? clientDir : undefined, startAt }).listen(port);

const lan = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal);
console.log(`Oyun hazır:         http://localhost:${port}`);
for (const i of lan) console.log(`Aynı ağdakiler için: http://${i!.address}:${port}`);
if (startAt > 0) console.log(`Turlar ${startAt}. saniyeden başlıyor.`);

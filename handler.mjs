import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { connectDatabase } from './database.mjs';
import { respondToLedger } from './ledger.mjs';

let sql;

export default async function handler(incoming, outgoing) {
  const protocol = incoming.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  const origin = protocol + '://' + incoming.headers.host;
  const hasBody = !['GET', 'HEAD'].includes(incoming.method);
  const request = new Request(new URL(incoming.url, origin), {
    method: incoming.method,
    headers: incoming.headers,
    ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {})
  });
  const response = await respondToLedger(request, (...args) => {
    sql ??= connectDatabase();
    return sql?.query(...args);
  });
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
  else outgoing.end();
}

import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';
import { connectDatabase } from './database.mjs';

try {
  const sql = connectDatabase();
  if (sql) {
    await sql.query(`
      CREATE TABLE IF NOT EXISTS trips (
        access_hash TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0
      )
    `);
    console.log('Database ready.');
  } else {
    console.log('Connect Neon to this project and redeploy to enable shared trips.');
  }
} catch {
  throw new Error('Could not prepare the database. Check the Neon connection and DATABASE_URL.');
}

const output = '.vercel/output';
const staticDirectory = output + '/static';
const functionDirectory = output + '/functions/api/ledger.func';
const driverPath = 'node_modules/@neondatabase/serverless';

await mkdir(staticDirectory, { recursive: true });
await mkdir(functionDirectory + '/node_modules/@neondatabase', { recursive: true });
await Promise.all([
  ...['index.html', 'style.css', 'app.js', 'settlement.js', 'icon.svg']
    .map(file => copyFile(file, staticDirectory + '/' + file)),
  ...['handler.mjs', 'ledger.mjs', 'database.mjs']
    .map(file => copyFile(file, functionDirectory + '/' + file)),
  cp(driverPath, functionDirectory + '/' + driverPath, { recursive: true }),
  writeFile(functionDirectory + '/.vc-config.json', JSON.stringify({
    runtime: 'nodejs24.x',
    handler: 'handler.mjs',
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
    supportsResponseStreaming: true
  })),
  writeFile(output + '/config.json', JSON.stringify({
    version: 3,
    routes: [
      {
        src: '/.*',
        headers: {
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        },
        continue: true
      },
      { src: '^/$', dest: '/index.html' },
      { handle: 'filesystem' }
    ]
  }))
]);

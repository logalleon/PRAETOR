// Local sandbox server. Serves the page, and reads and writes the two data files.
import http from 'node:http';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateGame, validateBuilds } from './engine.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/engine.js': ['engine.js', 'text/javascript'],
  '/hex.js': ['hex.js', 'text/javascript'],
  '/combat.js': ['combat.js', 'text/javascript'],
  '/enemy-styles.js': ['enemy-styles.js', 'text/javascript'],
  '/enemy-logic.js': ['enemy-logic.js', 'text/javascript'],
  '/combat-view.js': ['combat-view.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const VALIDATE = { game: validateGame, builds: validateBuilds };

export function createServer(dataDir = path.join(HERE, '..', 'data')) {
  const fileFor = (name) => path.join(dataDir, `${name}.json`);

  async function load(name) {
    const text = await readFile(fileFor(name), 'utf8');
    const version = createHash('sha1').update(text).digest('hex');
    try {
      const data = JSON.parse(text);
      const errors = VALIDATE[name](data);
      return errors.length ? { version, errors } : { version, data };
    } catch (e) {
      return { version, errors: [`data/${name}.json isn't valid JSON: ${e.message}`] };
    }
  }

  async function save(name, { version, data }) {
    const errors = VALIDATE[name](data);
    if (errors.length) return [422, { errors }];
    const current = await load(name);
    if (current.version !== version) return [409, { errors: [`data/${name}.json changed on disk since this page loaded it.`] }];
    const target = fileFor(name);
    await writeFile(`${target}.tmp`, JSON.stringify(data, null, 2) + '\n');
    await rename(`${target}.tmp`, target);
    return [200, await load(name)];
  }

  let writes = Promise.resolve(); // one save at a time

  return http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      // Other websites must not be able to reach this server through the browser.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { errors: ['Local use only.'] });
      const { pathname } = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && PAGES[pathname]) {
        const [file, type] = PAGES[pathname];
        return send(200, await readFile(path.join(HERE, file), 'utf8'), type);
      }
      if (req.method === 'GET' && pathname === '/api/data') {
        const [game, builds] = await Promise.all([load('game'), load('builds')]);
        return send(200, { game, builds });
      }
      const name = pathname.match(/^\/api\/(game|builds)$/)?.[1];
      if (req.method === 'PUT' && name) {
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { errors: ['Send JSON.'] });
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const job = writes.then(() => save(name, body));
        writes = job.catch(() => {});
        return send(...await job);
      }
      return send(404, { errors: ['Not found.'] });
    } catch (e) {
      return send(500, { errors: [e.message] });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4747;
  const server = createServer();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=${port + 1} npm start` : e.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => console.log(`PRAETOR sandbox: http://localhost:${port}`));
}

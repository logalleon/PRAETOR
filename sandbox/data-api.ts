// Reads and writes the two data files for the page, as part of the Vite server.
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';
import { validateBuilds, validateGame } from './engine.ts';
import type { Build, Game } from './types.ts';

export interface DataFiles { game: Game; builds: Build[] }
export type FileName = keyof DataFiles;
/** A file as the page sees it. `version` changes whenever the file does. */
export type Loaded<T> = { version: string; data: T; errors?: undefined } | { version: string; errors: string[]; data?: undefined };

const VALIDATE = { game: validateGame, builds: validateBuilds };
const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A request handler for /api. It passes on everything else. */
export function dataApi(dataDir = DATA_DIR) {
  const fileFor = (name: FileName) => path.join(dataDir, `${name}.json`);

  async function load<N extends FileName>(name: N): Promise<Loaded<DataFiles[N]>> {
    const text = await readFile(fileFor(name), 'utf8');
    const version = createHash('sha1').update(text).digest('hex');
    try {
      const data = JSON.parse(text);
      const errors = VALIDATE[name](data);
      return errors.length ? { version, errors } : { version, data };
    } catch (e) {
      return { version, errors: [`data/${name}.json isn't valid JSON: ${message(e)}`] };
    }
  }

  async function save(name: FileName, { version, data }: { version: string; data: Game & Build[] }): Promise<[number, unknown]> {
    const errors = VALIDATE[name](data);
    if (errors.length) return [422, { errors }];
    const current = await load(name);
    if (current.version !== version) return [409, { errors: [`data/${name}.json changed on disk since this page loaded it.`] }];
    const target = fileFor(name);
    await writeFile(`${target}.tmp`, JSON.stringify(data, null, 2) + '\n');
    await rename(`${target}.tmp`, target);
    return [200, await load(name)];
  }

  let writes: Promise<unknown> = Promise.resolve(); // one save at a time

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (!pathname.startsWith('/api/')) return next();
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      // Other websites must not be able to reach this server through the browser.
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { errors: ['Local use only.'] });
      if (req.method === 'GET' && pathname === '/api/data') {
        const [game, builds] = await Promise.all([load('game'), load('builds')]);
        return send(200, { game, builds });
      }
      const name = pathname.match(/^\/api\/(game|builds)$/)?.[1] as FileName | undefined;
      if (req.method === 'PUT' && name) {
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { errors: ['Send JSON.'] });
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const job = writes.then(() => save(name, body));
        writes = job.catch(() => {});
        return send(...await job);
      }
      return send(404, { errors: ['Not found.'] });
    } catch (e) {
      return send(500, { errors: [message(e)] });
    }
  };
}

/** Adds the API to both `npm start` and `npm run preview`. */
export function dataApiPlugin(dataDir?: string): Plugin {
  return {
    name: 'praetor-data-api',
    configureServer: ({ middlewares }) => { middlewares.use(dataApi(dataDir)); },
    configurePreviewServer: ({ middlewares }) => { middlewares.use(dataApi(dataDir)); },
  };
}

// Ponte de teste: o mesmo que o aplicativo faz, com o SQLite do Node.
import { DatabaseSync } from 'node:sqlite'; import * as fs from 'node:fs'; import path from 'node:path';
export function ponteNode(dir, modelos) {
  const db = new DatabaseSync(path.join(dir, 'orbe.db')); db.exec('pragma foreign_keys=on');
  const abs = (c) => { const a = path.resolve(dir, 'arquivos', c); if (!a.startsWith(path.resolve(dir, 'arquivos') + path.sep)) throw new Error('caminho'); return a; };
  return {
    fecha: () => db.close(), db,
    async sql(passos) {
      db.exec('begin immediate');
      try {
        const r = passos.map(({ s, p = [] }) => { const st = db.prepare(s); if (/^\s*select/i.test(s)) { st.setReturnArrays(true); return st.all(...p); } st.run(...p); return []; });
        db.exec('commit'); return r;
      } catch (e) { db.exec('rollback'); throw e; }
    },
    async grava(c, d, mais) { fs.mkdirSync(path.dirname(abs(c)), { recursive: true }); fs[mais ? 'appendFileSync' : 'writeFileSync'](abs(c), d); },
    async le(c) { return fs.existsSync(abs(c)) ? new Uint8Array(fs.readFileSync(abs(c))) : null; },
    async copia(a, b) { fs.mkdirSync(path.dirname(abs(b)), { recursive: true }); fs.copyFileSync(abs(a), abs(b)); },
    async apaga(c) { fs.rmSync(abs(c), { force: true }); },
    async modelo(n) { return new Uint8Array(fs.readFileSync(path.join(modelos, path.basename(n)))); },
  };
}

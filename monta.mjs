// Monta o ORBE inteiro numa pasta só, vazia e pronta para abrir (Windows).   npm run orbe [-- <pasta>]
// Sem dizer a pasta, sai em ./ORBE. Se ela já existir, só o programa é trocado: os dados não são tocados.
import { execFileSync } from 'node:child_process'; import * as fs from 'node:fs'; import path from 'node:path';
const raiz = import.meta.dirname, orbe = path.resolve(process.argv[2] ?? path.join(raiz, 'ORBE')), web = path.join(raiz, '.next-orbe', 'web');
if (process.platform !== 'win32') { console.error('Por enquanto a pasta única é montada só no Windows.'); process.exit(1); }
if (Number(process.versions.node.split('.')[0]) < 24) { console.error('Preciso do Node 24 ou mais novo (este é o ' + process.version + ').'); process.exit(1); }
const env = { ...process.env, ORBE_DIST: '.next-orbe', NEXT_TELEMETRY_DISABLED: '1' }, roda = (...a) => execFileSync(process.execPath, a, { cwd: raiz, env, stdio: 'inherit' });
const ts = path.join(raiz, 'tsconfig.json'), antes = fs.readFileSync(ts); // o Next anota nele a pasta da montagem
try { roda('node_modules/next/dist/bin/next', 'build'); } finally { fs.writeFileSync(ts, antes); }
roda('celular/monta.mjs', web);
fs.mkdirSync(orbe, { recursive: true }); roda('computador/monta.mjs', web, orbe);
fs.writeFileSync(path.join(orbe, 'LEIA-ME.txt'), `ORBE

1. Deixe esta pasta onde quiser: no computador, num HD externo ou num pendrive.
2. Abra "Abrir ORBE". Ele aparece no navegador, sem internet e sem instalar nada.
3. Coloque fotos, vídeos, músicas e documentos na pasta backup-pessoal (ela aparece na primeira abertura).
4. Antes de copiar a pasta ou retirar o pendrive, use "Fechar ORBE".

Tudo o que é seu fica aqui dentro:
  dados            o que você escreve, as páginas e os anexos
  backup-pessoal   seus arquivos, mostrados no Gerenciador
  copias           uma cópia dos dados por dia, guardada por 30 dias

Para ter o seu ORBE em outro computador, copie a pasta inteira.
Com uma cópia em X:\\ORBE, na raiz de um pendrive ou HD, os dois ficam iguais sempre que ele for ligado.

Se o Windows avisar que não conhece o arquivo: Mais informações > Executar assim mesmo.
`.replaceAll('\n', '\r\n'));
console.log('\nPronto: abra "Abrir ORBE" em ' + orbe);

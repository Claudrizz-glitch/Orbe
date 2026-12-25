// node sincronia/cli.mjs cria <pasta> <nome>
// node sincronia/cli.mjs chave-nova <pasta> <nome>
// node sincronia/cli.mjs sincroniza <pasta> <pasta> [--simula] [--completo] [--confirma-exclusoes | --restaura]
import { criaCopia, novaChave, sincroniza } from './nucleo.mjs';

const args = process.argv.slice(2), op = (o) => args.includes(o), [cmd, x, y] = args.filter((a) => !a.startsWith('--'));
try {
  if (cmd === 'cria' && y) console.log(`Cópia criada: ${(await criaCopia(x, y)).nome}`);
  else if (cmd === 'chave-nova' && y) console.log(`Chave nova: ${(await novaChave(x, y)).nome}`);
  else if (cmd === 'sincroniza' && y) {
    const r = await sincroniza(x, y, { simula: op('--simula'), completo: op('--completo'), exclusoes: op('--confirma-exclusoes') ? 'confirma' : op('--restaura') ? 'restaura' : undefined });
    console.log(r.simulado ? 'Simulação (nada foi alterado):' : 'Sincronizado:');
    for (const l of r.lados) console.log(`  ${l.copia}: recebe ${l.recebe} (${(l.bytes / 1024 ** 2).toFixed(1)} MB), move ${l.move}, manda ${l.exclui} para a lixeira`);
    for (const c of r.conflitos) console.log(`  Mudou nos dois lados: ${c.arquivo}\n    a outra versão ficou em: ${c.outra}`);
    if (r.renomes.length) console.log(`  Mesmo conteúdo com outro nome: ${r.renomes.length}`);
    for (const t of [...r.avisos, ...r.falhas]) console.log(`  ! ${t}`);
    if (r.falhas.length) process.exitCode = 2;
  } else { console.log('Uso: cria | chave-nova | sincroniza (veja o início deste arquivo)'); process.exitCode = 1; }
} catch (e) {
  if (!e.codigo) throw e;
  console.error(e.message);
  for (const f of (e.arquivos ?? []).slice(0, 20)) console.error(`  ${f}`);
  process.exitCode = 1;
}

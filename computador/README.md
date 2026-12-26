# ORBE para Windows, numa pasta só

A pasta `ORBE` contém tudo: programa, banco, anexos e arquivos pessoais. Não instala nada, não usa internet nem servidor externo. É a mesma pasta usada no celular (`celular/`).

```
ORBE/
  Abrir ORBE.cmd    Fechar ORBE.cmd
  programa/         Node portátil, servidor.mjs, motor.cjs (as mesmas rotas do site), web/ (a mesma tela)
  dados/            orbe.db (SQLite) e arquivos/
  backup-pessoal/   fotos, vídeos, músicas e documentos
  miniaturas/       o ORBE refaz se faltar
```

Montar (depois de `npm run build`): `node celular/monta.mjs <web>` e `node computador/monta.mjs <web> <pasta ORBE>`. Os dados da pasta não são tocados.

- **Outro computador:** feche o ORBE, copie a pasta inteira e abra `Abrir ORBE.cmd`. A cópia ganha identidade própria na sincronização; um pendrive que só mudou de computador continua o mesmo aparelho.
- **Acesso:** só pelo próprio computador (127.0.0.1). Porta e chave ficam em `~/.orbe`, fora da pasta.
- **Falhas:** `ORBE/registro.txt` (só caminhos, nunca conteúdo).
- **Conferir:** `compara.mjs` compara dois ORBEs ligados; `prova-duas.mjs` sincroniza duas pastas de teste.

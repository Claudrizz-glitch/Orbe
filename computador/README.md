# ORBE para Windows, numa pasta só

A pasta `ORBE` contém tudo: programa, banco, anexos e arquivos pessoais. Não instala nada, não usa internet nem servidor externo. É a mesma pasta usada no celular (`celular/`).

```
ORBE/
  Abrir ORBE.cmd    Fechar ORBE.cmd
  programa/         Node portátil, servidor.mjs, motor.cjs (as mesmas rotas do site), web/ (a mesma tela)
  dados/            orbe.db (SQLite) e arquivos/
  backup-pessoal/   fotos, vídeos, músicas e documentos
  miniaturas/       o ORBE refaz se faltar
  copias/           uma cópia do banco por dia (30 dias) e, em apagados/, o que saiu dos anexos
  sincronia/        o que já foi combinado com cada aparelho, e conexoes.log
```

Montar (depois de `npm run build`): `node celular/monta.mjs <web>` e `node computador/monta.mjs <web> <pasta ORBE>`. Os dados da pasta não são tocados. Com `ORBE_ADB=<pasta do platform-tools>` (caminho C:/…), a pasta leva o adb e sincroniza pelo cabo.

- **Outro computador:** feche o ORBE, copie a pasta inteira e abra `Abrir ORBE.cmd`. A cópia ganha identidade própria na sincronização; um pendrive que só mudou de computador continua o mesmo aparelho.
- **Sincronizar:** `conexao.mjs` acompanha o servidor; ao ligar no cabo um celular com ORBE, combina dados, anexos e a `backup-pessoal`.
- **Pendrive ou HD externo:** com uma cópia da pasta em `X:\ORBE`, na raiz do disco, `pastas.mjs` deixa os dois iguais ao ligar o disco e a cada mudança. Só entra cópia deste mesmo ORBE (chave `sincronia.familia`, criada na primeira abertura e levada na cópia); nenhum programa do disco é executado. Quando `sincronia/conexoes.log` diz "pode ser retirado", nada está aberto nele.
- **Ligar com o Windows:** uma tarefa ao entrar, com `conhost.exe --headless <ORBE>\programa\node.exe <ORBE>\programa\abre.mjs vigia`; ele religa o ORBE se cair.
- **Acesso:** só pelo próprio computador (127.0.0.1). Porta e chave ficam em `~/.orbe`, fora da pasta.
- **Falhas:** `ORBE/registro.txt` (só caminhos, nunca conteúdo).
- **Conferir:** `compara.mjs` compara dois ORBEs ligados; `prova-duas.mjs` sincroniza duas pastas de teste.

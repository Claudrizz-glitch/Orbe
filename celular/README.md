# ORBE local (Android)

O ORBE inteiro dentro do celular, sem servidor, Wi-Fi ou internet. Usa o mesmo código do site:

- `motor.ts` roda as rotas de `src/app/api` num WebView escondido; `sqlite.ts` guarda em SQLite e numa pasta de arquivos do cartão SD.
- Tudo o que é da pessoa mora na pasta `ORBE` do cartão (`Pasta.java`): `dados`, `miniaturas` e o instalador. Desinstalar o aplicativo não apaga nada.
- `cliente.tsx` monta a mesma tela de `src/app/page.tsx`.
- `rede.ts` repete leituras que falharam e anota falhas em `ORBE/registro.txt` (só caminhos, nunca conteúdo).
- A pasta `backup-pessoal` só muda pelo Gerenciador; as regras são as mesmas do computador (`../sincronia/pasta.mjs`).
- `sincronia.ts` é o lado do celular na sincronização com outro ORBE; as regras ficam em `../sincronia/dados.mjs`.
- `android/` é o aplicativo: um servidor que só o próprio aparelho alcança (127.0.0.1), com uma chave criada na instalação.

Um aplicativo recém-instalado abre um ORBE vazio, com as páginas iniciais de `modelos/`.

Montar: `npm run build`, `node celular/monta.mjs <web>` e `bash celular/android/monta.sh <ferramentas Android> <web>`.
Conferir com um ORBE hospedado: `node celular/teste/compara.mjs <endereço> <pasta dos dados>`.

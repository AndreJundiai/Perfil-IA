# Publicar o Perfil IA na Google Play

Tudo o que é técnico já está pronto no repositório. Esta lista é o que falta fazer na sua conta.

## ⚠️ Antes de tudo: o nome

"Perfil" é o nome de um jogo de tabuleiro brasileiro famoso e registrado como marca. A loja pode recusar ou remover o app se houver reclamação de marca. Recomendo publicar com um nome próprio, por exemplo:

- **Quem Sou Eu? IA**
- **Dicas & Mistérios**
- **Adivinha IA**

Para trocar o nome que aparece no celular: edite `"appName"` em `capacitor.config.json` e `app_name` / `title_activity_main` em `android/app/src/main/res/values/strings.xml`. Se quiser, peça que eu troque o nome no app todo.

## 1. Conta de desenvolvedor (você)

1. Crie a conta em https://play.google.com/console (taxa única de US$ 25).
2. Confirme a identidade (documento) quando o Google pedir.
3. **Contas pessoais novas** precisam fazer um **teste fechado com pelo menos 12 pessoas por 14 dias seguidos** antes de liberar a produção. Junte 12 amigos com conta Google e Android.

## 2. Chave de assinatura (uma vez só)

No seu computador, com o Java instalado:

```bash
bash scripts/criar-chave.sh
```

Guarde o arquivo `perfil-ia-upload.jks` e a senha num lugar seguro (sem eles você não consegue atualizar o app). Cadastre os 4 segredos que o script mostra em
**GitHub → Settings → Secrets and variables → Actions → New repository secret**.

## 3. Gerar o arquivo para a loja (.aab)

Em **GitHub → Actions → "Play Store (AAB assinado)" → Run workflow**, informe a versão (ex.: `1.0.0`). Ao terminar, baixe o artefato **perfil-ia-playstore-aab** e descompacte: o arquivo é `app-release.aab`.

Na primeira vez que enviar, aceite a **Assinatura de apps do Google Play** (o Google guarda a chave final; a sua é a "chave de upload").

## 4. Ficha da loja (Play Console → Presença na loja)

Os arquivos estão nesta pasta `store/`:

| Campo | Arquivo / texto |
| --- | --- |
| Ícone (512×512) | `icone-512.png` |
| Gráfico de destaque (1024×500) | `destaque-1024x500.png` |
| Capturas de tela do celular (2 a 8) | `tela-1-inicio.png` … `tela-6-minigame.png` (1080×1920) |
| Nome do app (até 30 caracteres) | veja "Textos" abaixo |
| Descrição curta (até 80) | veja "Textos" abaixo |
| Descrição completa (até 4000) | veja "Textos" abaixo |
| Política de privacidade (URL) | `https://andrejundiai.github.io/Perfil-IA/privacidade.html` (depois de ativar o GitHub Pages). **Antes, troque o e-mail de contato em `public/privacidade.html`.** |
| Categoria | Jogos → Palavras (ou Trivia) |
| E-mail de contato | o seu |

## 5. Questionários obrigatórios (Play Console → Conteúdo do app)

- **Classificação de conteúdo (IARC):** jogo de perguntas, sem violência, sem conteúdo sexual, sem apostas, sem compras. Tem interação entre jogadores (multiplayer com nomes), sem chat livre. Resultado esperado: Livre / L.
- **Público-alvo:** escolha **13 anos ou mais** (o app não foi feito para o programa "Família"; marcar menores de 13 exige regras extras).
- **Anúncios:** o app **não** contém anúncios.
- **Segurança dos dados (Data safety)** — respostas recomendadas, revise antes de enviar:
  - Coleta ou compartilha dados? **Sim, compartilha**: o nome de jogador é enviado aos outros jogadores da partida (ação do usuário) e o termo buscado vai à Wikipédia quando o usuário usa "Buscar na internet".
  - Dados guardados só no aparelho (pontuação, fichas, cartas) **não** contam como coleta.
  - Dados criptografados em trânsito: **Sim** (HTTPS e WebRTC).
  - O usuário pode pedir exclusão: **Sim** (limpar dados ou desinstalar; não há conta).
- **Permissões:** Bluetooth (partida sem internet entre celulares próximos). Localização só é pedida em Android 11 ou anterior, exigência do sistema para procurar Bluetooth; o app não usa a localização.
- **Acesso ao app:** todo o app funciona sem login.

## 6. Testes e lançamento

1. **Teste interno**: envie o `.aab`, instale no seu celular pela loja e jogue tudo (sozinho, Máquina, internet, Bluetooth, impressão, minigame).
2. **Teste fechado**: 12+ testadores por 14 dias (exigência para conta pessoal nova).
3. **Produção**: peça a liberação. A revisão do Google costuma levar de alguns dias a uma semana.

## Textos

**Nome (sugestão):** Quem Sou Eu? IA – Jogo de Dicas

**Descrição curta:**
Adivinhe quem, o quê ou onde com o menor número de dicas. Jogue com amigos!

**Descrição completa:**

Uma carta misteriosa, 20 dicas e uma pergunta: quem, o quê ou onde? Quanto menos dicas você precisar, mais pontos ganha!

🎲 34 TEMAS
Futebol, Ciência, Música, Cidades, Animais, Espaço, Folclore, Mitologia, Filmes, Super-heróis, Dinossauros e muito mais. São 80 cartas prontas que funcionam sem internet, e mais de 1.700 cartas que você baixa pela internet, com mais de 50 por tema.

👥 JOGUE COM AMIGOS
• No mesmo celular: passe o aparelho na vez de cada um.
• Pela internet: crie uma sala e mande o código de 4 letras.
• Por Bluetooth: sem internet, com os celulares perto.

🤖 DESAFIE A MÁQUINA
Coloque jogadores Máquina nos níveis fácil, médio ou difícil. Eles pensam, chutam e às vezes erram!

🏃 MINIGAME: CORRIDA DAS DICAS
Corra, pule nos blocos "?" para revelar as dicas, pegue fichas e descubra a resposta antes da bandeira.

🖨️ IMPRIMA E JOGUE NO PAPEL
Monte folhas com as cartas e as respostas de cabeça para baixo para jogar em família, na escola ou na festa.

🌐 CARTAS NOVAS DA INTERNET
Digite qualquer pessoa, lugar ou coisa e o jogo monta uma carta nova a partir da Wikipédia.

Sem cadastro, sem anúncios. Seu progresso fica salvo no seu celular.

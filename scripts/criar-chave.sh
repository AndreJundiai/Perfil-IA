#!/usr/bin/env bash
# Cria a chave de assinatura do app para a Play Store (faça isso UMA vez, no seu computador).
# Requer o Java (keytool). Guarde o arquivo .jks e as senhas em lugar seguro:
# sem eles você não consegue publicar atualizações do app.
set -euo pipefail

ARQUIVO="${1:-perfil-ia-upload.jks}"
ALIAS="perfil-ia"

if [ -e "$ARQUIVO" ]; then
  echo "Já existe $ARQUIVO. Não vou sobrescrever." >&2
  exit 1
fi
command -v keytool >/dev/null || { echo "Instale o Java (JDK) para ter o keytool." >&2; exit 1; }

read -r -s -p "Escolha uma senha para a chave (mínimo 6 caracteres): " SENHA; echo
read -r -s -p "Repita a senha: " SENHA2; echo
[ "$SENHA" = "$SENHA2" ] || { echo "As senhas não conferem." >&2; exit 1; }
[ "${#SENHA}" -ge 6 ] || { echo "Senha curta demais." >&2; exit 1; }
read -r -p "Seu nome ou o nome do estúdio (aparece no certificado): " NOME

keytool -genkeypair -v -keystore "$ARQUIVO" -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$SENHA" -keypass "$SENHA" -dname "CN=${NOME:-Perfil IA}, C=BR" >/dev/null

echo
echo "Chave criada: $ARQUIVO (guarde uma cópia em lugar seguro, fora do repositório)."
echo
echo "Agora cadastre 4 segredos no GitHub (Settings → Secrets and variables → Actions → New repository secret):"
echo "  PERFIL_KEYSTORE_BASE64  = o conteúdo do arquivo perfil-ia-upload.base64.txt (gerado agora)"
echo "  PERFIL_KEYSTORE_PASSWORD = a senha que você escolheu"
echo "  PERFIL_KEY_PASSWORD      = a mesma senha"
echo "  PERFIL_KEY_ALIAS         = $ALIAS"
base64 < "$ARQUIVO" | tr -d '\n' > perfil-ia-upload.base64.txt
echo
echo "Depois de cadastrar, apague o arquivo perfil-ia-upload.base64.txt."

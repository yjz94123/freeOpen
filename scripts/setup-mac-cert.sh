#!/bin/bash
# 将 .env.mac 中的 MAC_CERT 证书导入到专用 signing keychain（本地开发最稳定方式）
# 使用方式：bash scripts/setup-mac-cert.sh
set -e

ENV_FILE="$(dirname "$0")/../.env.mac"
if [ -f "$ENV_FILE" ]; then
  export $(grep -v '^#' "$ENV_FILE" | grep -v '^$' | grep -v '^export' | xargs) 2>/dev/null || true
  source "$ENV_FILE" 2>/dev/null || true
fi

: "${MAC_CERT:?需要设置 MAC_CERT}"
: "${MAC_CERT_PASSWORD:?需要设置 MAC_CERT_PASSWORD}"
: "${KEYCHAIN_PASSWORD:?需要设置 KEYCHAIN_PASSWORD}"

CERT_PATH=$(mktemp /tmp/mac_cert.XXXXXX.p12)
SIGN_KEYCHAIN="$TMPDIR/signing.keychain-db"

# 创建专用 signing keychain（已存在则删除重建）
echo "创建专用 signing keychain..."
security delete-keychain "$SIGN_KEYCHAIN" 2>/dev/null || true
security create-keychain -p "$KEYCHAIN_PASSWORD" "$SIGN_KEYCHAIN"
security set-keychain-settings -lut 21600 "$SIGN_KEYCHAIN"
security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$SIGN_KEYCHAIN"

# 解码并导入证书
echo "$MAC_CERT" | base64 --decode > "$CERT_PATH"

echo "导入证书到 signing keychain..."
security import "$CERT_PATH" -k "$SIGN_KEYCHAIN" -P "$MAC_CERT_PASSWORD" \
  -T /usr/bin/codesign -T /usr/bin/security
rm -f "$CERT_PATH"

# 设置 partition list（macOS Monterey+ 必须）
echo "设置 keychain 分区权限..."
security set-key-partition-list \
  -S apple-tool:,apple:,codesign: \
  -s -k "$KEYCHAIN_PASSWORD" \
  "$SIGN_KEYCHAIN"

# 导入 Apple Developer ID 中间证书（两个版本都尝试）
echo "导入 Apple 中间证书..."
for URL in \
  "https://www.apple.com/certificateauthority/DeveloperIDCA.cer" \
  "https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer"; do
  FILE=$(mktemp /tmp/apple_cert.XXXXXX.cer)
  if curl -fsSL "$URL" -o "$FILE" 2>/dev/null; then
    security import "$FILE" -k "$SIGN_KEYCHAIN" 2>/dev/null && echo "  OK: $URL" || echo "  已存在: $URL"
  fi
  rm -f "$FILE"
done

# 加入 keychain 搜索列表
echo "加入 keychain 搜索列表..."
security list-keychains -d user -s "$SIGN_KEYCHAIN" "$HOME/Library/Keychains/login.keychain-db"

echo ""
echo "完成！验证命令："
echo "  security find-identity -v -p codesigning"

#!/usr/bin/env bash
# 高日·读 —— 阿里云香港轻量 / Ubuntu 22.04 一键部署
# 用法（在服务器上，root）：
#   1) 本地打包上传：  scp -r D:\高日\gaori-agent root@<IP>:/opt/gaori
#   2) 服务器执行：    cd /opt/gaori && bash deploy/install.sh 你的域名
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR="/opt/gaori"
NODE_MAJOR=22

if [[ -z "$DOMAIN" ]]; then
  echo "用法: bash deploy/install.sh your-domain.com"
  exit 1
fi

echo "==> 1/6 基础包"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

echo "==> 2/6 Node ${NODE_MAJOR}"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -c2- | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y -qq nodejs
fi
node -v

echo "==> 3/6 .env"
cd "$APP_DIR"
if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "!! 已生成 .env，请填入 LLM_API_KEY 后重新运行本脚本"
  exit 2
fi
grep -q '^LLM_API_KEY=.\+' .env || { echo "!! .env 里的 LLM_API_KEY 还是空的"; exit 3; }

echo "==> 4/6 知识库"
if [[ ! -f data/corpus.json ]]; then
  echo "!! 缺少 data/corpus.json，请在本地先跑 build_kb.py 再上传整个目录"
  exit 4
fi

echo "==> 5/6 systemd"
cat > /etc/systemd/system/gaori.service <<EOF
[Unit]
Description=gaori-read
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=$(command -v node) ${APP_DIR}/src/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now gaori
sleep 1
systemctl --no-pager --lines=5 status gaori || true

echo "==> 6/6 Caddy 反代 + 自动 HTTPS"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -qq
  apt-get install -y -qq caddy
fi

cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    encode gzip
    reverse_proxy 127.0.0.1:8899 {
        flush_interval -1
    }
    header {
        -Server
    }
}
EOF
systemctl reload caddy || systemctl restart caddy

echo
echo "==> 完成"
echo "    访问： https://${DOMAIN}"
echo "    日志： journalctl -u gaori -f"
echo "    自检： curl -s localhost:8899/healthz"

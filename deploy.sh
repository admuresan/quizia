#!/bin/bash
# Deployment script for Quizia
# Copies files to BlackGrid server. No sudo needed if /BlackGrid exists.

set -e

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECTS_ROOT="$( cd "$SCRIPT_DIR/.." && pwd )"
CENTRAL_SSH="$PROJECTS_ROOT/ssh"
SSH_KEY="$CENTRAL_SSH/ssh-key-2025-12-26.key"
cd "$SCRIPT_DIR"

SERVER_IP="192.168.2.86"
SERVER_USER="remoteterminal"
PYTHON_BIN=""
for candidate in python python3 py; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c "import json" >/dev/null 2>&1; then
        PYTHON_BIN="$candidate"
        break
    fi
done
[ -z "$PYTHON_BIN" ] && { echo "Python is required to read the deploy config"; exit 1; }
for cfg in "$CENTRAL_SSH/deploy_config" "$CENTRAL_SSH/deploy_config.json"; do
    [ -f "$cfg" ] || continue
    CFG_PATH="$cfg"
    if command -v cygpath >/dev/null 2>&1; then
        CFG_PATH=$(cygpath -w "$cfg")
    fi
    SERVER_IP=$("$PYTHON_BIN" -c "import json,sys; d=json.load(open(sys.argv[1])); print(d.get('internalIP') or d.get('prod_server_ip','192.168.2.86'))" "$CFG_PATH")
    SERVER_USER=$("$PYTHON_BIN" -c "import json,sys; d=json.load(open(sys.argv[1])); print(d.get('username','remoteterminal'))" "$CFG_PATH")
    break
done
SERVER_IP="${SERVER_IP:-192.168.2.86}"
SERVER_USER="${SERVER_USER:-remoteterminal}"

APP_NAME="quizia"
APP_DIR="/BlackGrid/$APP_NAME"
SSH="ssh -i $SSH_KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null"
SCP="scp -i $SSH_KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null"

echo "=========================================="
echo "Deploying Quizia (files only)"
echo "=========================================="
echo "Server: $SERVER_USER@$SERVER_IP"
echo "App Directory: $APP_DIR"
echo "=========================================="

[ ! -f "$SSH_KEY" ] && { echo "❌ SSH key not found"; exit 1; }
chmod 600 "$SSH_KEY"

$SSH "$SERVER_USER@$SERVER_IP" "mkdir -p $APP_DIR" || { echo "❌ Failed to create $APP_DIR"; exit 1; }

echo "📦 Copying files..."
TEMP_DIR=$(mktemp -d 2>/dev/null || echo "/tmp/deploy_$$")
trap "rm -rf $TEMP_DIR" EXIT
tar --exclude='__pycache__' --exclude='*.pyc' --exclude='.git' \
    --exclude='.vscode' --exclude='.idea' --exclude='app/data' \
    --exclude='app/quizes/*.json' --exclude='app/uploads/*' \
    --exclude='app/rooms' --exclude='ssh' \
    -czf "$TEMP_DIR/app.tar.gz" .

$SCP "$TEMP_DIR/app.tar.gz" "$SERVER_USER@$SERVER_IP:/tmp/"
$SSH "$SERVER_USER@$SERVER_IP" "cd $APP_DIR && tar -xzf /tmp/app.tar.gz && rm /tmp/app.tar.gz"

echo "🔧 Setting up directories and initial data..."
$SSH "$SERVER_USER@$SERVER_IP" "cd $APP_DIR && mkdir -p app/data app/quizes app/uploads app/rooms app/static/avatars && \
    ([ -f app/data/auth.json ] && [ -s app/data/auth.json ]) || echo '{\"users\": {}}' > app/data/auth.json; \
    ([ -f app/data/requests.json ] && [ -s app/data/requests.json ]) || echo '{\"requests\": []}' > app/data/requests.json; \
    ([ -f app/data/stats.json ] && [ -s app/data/stats.json ]) || echo '{\"quiz_runs\": []}' > app/data/stats.json"

echo "🔐 Ensuring default quizmaster account exists (create only if missing; never reset password)..."
$SSH "$SERVER_USER@$SERVER_IP" "cd $APP_DIR && ./venv/bin/python setup_admin.py"

echo "🔄 Restarting Quizia..."
$SSH "$SERVER_USER@$SERVER_IP" "APP_DIR='$APP_DIR' bash -s" << 'ENDRESTART'
set -e
PID=""
if command -v ss >/dev/null 2>&1; then
    PID=$(ss -lntp 2>/dev/null | awk '/:6005 / { if (match($0, /pid=[0-9]+/)) { print substr($0, RSTART+4, RLENGTH-4); exit } }')
fi
if [ -z "$PID" ]; then
    PID=$(ps -eo pid,cmd | awk '/\/BlackGrid\/quizia\/venv\/bin\/python -u app.py/ && !/awk/ { print $1; exit }')
fi
if [ -n "$PID" ]; then
    kill "$PID" 2>/dev/null || true
    sleep 2
    if kill -0 "$PID" 2>/dev/null; then
        kill -9 "$PID" 2>/dev/null || true
        sleep 1
    fi
fi
cd "$APP_DIR"
export PATH="$APP_DIR/venv/bin:$PATH"
export VIRTUAL_ENV="$APP_DIR/venv"
export FLASK_ENV=production
export PORT=6005
export SERVER_PORT=6005
export APPLICATION_ROOT=/quizia
nohup ./venv/bin/python -u app.py >/tmp/quizia-deploy.log 2>&1 &
for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS -o /dev/null http://127.0.0.1:6005/; then
        echo "Quizia is running on port 6005"
        exit 0
    fi
    sleep 1
done
echo "Quizia did not answer on port 6005 after restart"
tail -n 40 /tmp/quizia-deploy.log || true
exit 1
ENDRESTART

echo "✅ Deployment complete!"
echo "Open https://blackgrid.ddns.net/quizia/"

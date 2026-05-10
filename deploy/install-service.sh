#!/usr/bin/env bash
# Install ga-web as a systemd service with auto-start on boot.
# Usage: sudo ./deploy/install-service.sh [--port PORT] [--host HOST] [extra args...]

set -e

SERVICE_NAME="ga-web"
TEMPLATE_FILE="deploy/ga-web.service"
SYSTEMD_DIR="/etc/systemd/system"

# 参数解析
PORT="45028"
HOST="0.0.0.0"
EXTRA_ARGS=""

while [[ $# -gt 0 ]]; do
    case $1 in
        --port)
            PORT="$2"
            shift 2
            ;;
        --host)
            HOST="$2"
            shift 2
            ;;
        *)
            EXTRA_ARGS="$EXTRA_ARGS $1"
            shift
            ;;
    esac
done

if [ "$EUID" -ne 0 ]; then
    echo "请使用 sudo 运行此脚本"
    exit 1
fi

# 获取真实项目根目录（通过 install-service.sh 的相对位置推导）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# 自动检测用户（从项目目录的属主推断，或回退到当前 SUDO_USER）
DETECTED_USER="${SUDO_USER:-$(stat -c '%U' "$PROJECT_ROOT")}"
if [ -z "$DETECTED_USER" ] || [ "$DETECTED_USER" = "root" ]; then
    echo "错误: 无法自动检测运行用户，请检查项目目录属主"
    exit 1
fi

if [ ! -f "$PROJECT_ROOT/$TEMPLATE_FILE" ]; then
    echo "错误: 未找到模板文件 $PROJECT_ROOT/$TEMPLATE_FILE"
    exit 1
fi

# 检测 Python 解释器路径
PYTHON_PATH=""
VENV_BIN=""
if command -v uv &>/dev/null; then
    UV_BIN="$(command -v uv)"
    # 尝试获取 uv 管理的 Python 路径
    PYTHON_PATH="$(cd "$PROJECT_ROOT" && su - "$DETECTED_USER" -c "cd '$PROJECT_ROOT' && '$UV_BIN' run which python" 2>/dev/null || true)"
    if [ -n "$PYTHON_PATH" ]; then
        VENV_BIN="$(dirname "$PYTHON_PATH")"
    fi
fi

# 如果 uv 方式失败，尝试直接找 .venv/bin/python
if [ -z "$PYTHON_PATH" ] && [ -x "$PROJECT_ROOT/.venv/bin/python" ]; then
    PYTHON_PATH="$PROJECT_ROOT/.venv/bin/python"
    VENV_BIN="$PROJECT_ROOT/.venv/bin"
fi

# 最后回退到系统 python3
if [ -z "$PYTHON_PATH" ]; then
    PYTHON_PATH="$(command -v python3)"
    VENV_BIN="$(dirname "$PYTHON_PATH")"
    echo "警告: 未检测到 uv 虚拟环境，将使用系统 Python: $PYTHON_PATH"
fi

echo "=== 安装 ga-web systemd 服务 ==="
echo "  项目目录: $PROJECT_ROOT"
echo "  运行用户: $DETECTED_USER"
echo "  Python:   $PYTHON_PATH"
echo "  监听地址: $HOST:$PORT"
[ -n "$EXTRA_ARGS" ] && echo "  额外参数:$EXTRA_ARGS"
echo ""

# 读取模板并替换变量
SERVICE_CONTENT="$(cat "$PROJECT_ROOT/$TEMPLATE_FILE")"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{USER\}\}/$DETECTED_USER}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{PROJECT_ROOT\}\}/$PROJECT_ROOT}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{PYTHON\}\}/$PYTHON_PATH}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{VENV_BIN\}\}/$VENV_BIN}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{HOST\}\}/$HOST}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{PORT\}\}/$PORT}"
SERVICE_CONTENT="${SERVICE_CONTENT//\{\{EXTRA_ARGS\}\}/$EXTRA_ARGS}"

# 写入 systemd
SYSTEMD_SERVICE_FILE="$SYSTEMD_DIR/${SERVICE_NAME}.service"
echo "$SERVICE_CONTENT" > "$SYSTEMD_SERVICE_FILE"
chmod 644 "$SYSTEMD_SERVICE_FILE"

echo "已写入: $SYSTEMD_SERVICE_FILE"
echo ""

# 重载 systemd
systemctl daemon-reload

# 启用开机自启
systemctl enable "$SERVICE_NAME"

# 启动服务
systemctl start "$SERVICE_NAME"

sleep 1

# 检查状态
if systemctl is-active --quiet "$SERVICE_NAME"; then
    echo -e "\n✅ 服务已启动并运行"
else
    echo -e "\n⚠️  服务可能启动失败，请查看日志:"
    echo "   sudo journalctl -u $SERVICE_NAME -n 20 --no-pager"
fi

echo ""
echo "=== 安装完成 ==="
echo "查看状态: sudo systemctl status $SERVICE_NAME"
echo "查看日志: sudo journalctl -u $SERVICE_NAME -f"
echo ""
echo "常用命令:"
echo "  启动:   sudo systemctl start   $SERVICE_NAME"
echo "  停止:   sudo systemctl stop    $SERVICE_NAME"
echo "  重启:   sudo systemctl restart $SERVICE_NAME"
echo "  禁用:   sudo systemctl disable $SERVICE_NAME"

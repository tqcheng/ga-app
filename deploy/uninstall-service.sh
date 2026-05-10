#!/usr/bin/env bash
# Uninstall ga-web systemd service.
# Usage: sudo ./deploy/uninstall-service.sh

set -e

SERVICE_NAME="ga-web"
SYSTEMD_DIR="/etc/systemd/system"

if [ "$EUID" -ne 0 ]; then
    echo "请使用 sudo 运行此脚本"
    exit 1
fi

echo "=== 卸载 ga-web systemd 服务 ==="

# Stop and disable the service if it exists
if systemctl list-unit-files | grep -q "^${SERVICE_NAME}.service"; then
    echo "停止服务..."
    systemctl stop "$SERVICE_NAME" 2>/dev/null || true

    echo "禁用开机自启..."
    systemctl disable "$SERVICE_NAME" 2>/dev/null || true

    echo "移除服务文件..."
    rm -f "$SYSTEMD_DIR/${SERVICE_NAME}.service"

    echo "重载 systemd..."
    systemctl daemon-reload
else
    echo "服务 ${SERVICE_NAME} 未安装，无需卸载"
fi

echo ""
echo "=== 卸载完成 ==="

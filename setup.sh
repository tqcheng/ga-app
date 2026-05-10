#!/usr/bin/env bash
set -euo pipefail

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo -e "${GREEN}>>> 开始安装执行环境...${NC}"

# 1. 检查 uv 是否已安装
check_uv() {
    if command -v uv &> /dev/null; then
        UV_VERSION=$(uv --version)
        echo -e "${GREEN}✓ uv 已安装: ${UV_VERSION}${NC}"
        return 0
    else
        echo -e "${YELLOW}✗ uv 未安装${NC}"
        return 1
    fi
}

# 2. 安装 uv
install_uv() {
    echo -e "${YELLOW}>>> 正在安装 uv...${NC}"
    
    # 使用官方安装脚本
    if curl -LsSf https://astral.sh/uv/install.sh | sh; then
        echo -e "${GREEN}✓ uv 安装成功${NC}"
        
        # 尝试加载环境变量（如果安装到了 ~/.local/bin）
        if [ -f "$HOME/.local/bin/env" ]; then
            . "$HOME/.local/bin/env"
        elif [ -d "$HOME/.cargo/bin" ]; then
            export PATH="$HOME/.cargo/bin:$PATH"
        fi
        
        return 0
    else
        echo -e "${RED}✗ uv 安装失败${NC}"
        echo "请手动安装 uv: https://docs.astral.sh/uv/getting-started/installation/"
        exit 1
    fi
}

# 3. 同步 Python 环境
setup_environment() {
    cd "$PROJECT_ROOT"
    
    echo -e "${YELLOW}>>> 正在配置 Python 环境...${NC}"
    
    # 检查 pyproject.toml
    if [ ! -f "pyproject.toml" ]; then
        echo -e "${RED}✗ 未找到 pyproject.toml${NC}"
        exit 1
    fi
    
    # 创建/同步虚拟环境并安装依赖
    echo -e "${YELLOW}>>> 正在同步依赖...${NC}"
    uv sync
    
    echo -e "${GREEN}✓ 依赖同步完成${NC}"
}

# 4. 验证安装
verify_setup() {
    echo -e "${YELLOW}>>> 验证安装...${NC}"
    
    if [ -d ".venv" ]; then
        echo -e "${GREEN}✓ 虚拟环境已创建: .venv${NC}"
    fi
    
    if uv run python --version &> /dev/null; then
        PYTHON_VERSION=$(uv run python --version)
        echo -e "${GREEN}✓ Python 可用: ${PYTHON_VERSION}${NC}"
    fi
    
    echo ""
    echo -e "${GREEN}========================================${NC}"
    echo -e "${GREEN}  环境安装完成！${NC}"
    echo -e "${GREEN}========================================${NC}"
    echo ""
    echo "常用命令:"
    echo "  uv run python <script.py>  - 运行 Python 脚本"
    echo "  uv run <command>           - 在虚拟环境中运行命令"
    echo "  uv sync                    - 同步依赖"
    echo "  uv add <package>           - 添加依赖"
    echo ""
}

# 主流程
main() {
    if ! check_uv; then
        install_uv
        # 再次检查
        if ! check_uv; then
            echo -e "${RED}✗ uv 安装后仍无法找到，请检查 PATH 配置${NC}"
            exit 1
        fi
    fi
    
    setup_environment
    verify_setup
}

main "$@"

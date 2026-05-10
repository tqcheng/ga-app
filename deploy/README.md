# ga-web 部署说明

## 文件说明

| 文件 | 说明 |
|------|------|
| `ga-web.service` | systemd 服务配置**模板**（含占位符，请勿直接复制到 systemd） |
| `install-service.sh` | 安装脚本（读取模板并替换为实际路径，需 sudo） |
| `uninstall-service.sh` | 卸载脚本（需 sudo） |

## 安装

```bash
sudo ./deploy/install-service.sh
```

安装脚本会自动检测：
- 当前项目根目录
- 运行用户（根据目录属主或 `SUDO_USER`）
- Python 解释器路径（优先使用 `uv` 虚拟环境，其次 `.venv`，最后回退系统 `python3`）

安装后会：
- 根据模板生成实际的 systemd 服务文件
- 注册 systemd 服务 `ga-web`
- 设置开机自动启动
- 立即启动服务

### 自定义参数

```bash
# 指定端口
sudo ./deploy/install-service.sh --port 8080

# 指定监听地址
sudo ./deploy/install-service.sh --host 127.0.0.1

# 启动时同时启动 Telegram 和定时任务
sudo ./deploy/install-service.sh --tg --sched

# 组合使用
sudo ./deploy/install-service.sh --port 8080 --tg --sched
```

## 卸载

```bash
sudo ./deploy/uninstall-service.sh
```

卸载后会：
- 停止运行中的服务
- 移除开机自动启动
- 删除服务配置文件

## 常用命令

```bash
# 查看状态
sudo systemctl status ga-web

# 启动
sudo systemctl start ga-web

# 停止
sudo systemctl stop ga-web

# 重启
sudo systemctl restart ga-web

# 查看实时日志
sudo journalctl -u ga-web -f

# 禁用开机自启（保留服务）
sudo systemctl disable ga-web

# 重新启用开机自启
sudo systemctl enable ga-web
```

## 修改启动参数

如需修改运行参数，重新执行安装脚本即可（会自动覆盖旧配置）：

```bash
sudo ./deploy/install-service.sh --port 8080 --tg
```

或手动编辑 `/etc/systemd/system/ga-web.service`，保存后执行：

```bash
sudo systemctl daemon-reload
sudo systemctl restart ga-web
```

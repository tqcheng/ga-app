#!/usr/bin/env python3
"""Web-based launcher for GenericAgent."""

import os
import sys

script_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.join(script_dir, "GenericAgent")
sys.path.insert(0, project_dir)
sys.path.insert(0, script_dir)

import web.config as webcfg
from web.app import app, init_app
from web.service_manager import _SERVICE_SCRIPTS

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="GenericAgent Web Launcher")
    parser.add_argument("--port", type=int, default=45028)
    parser.add_argument("--host", type=str, default="0.0.0.0")
    parser.add_argument("--tg", action="store_true")
    parser.add_argument("--qq", action="store_true")
    parser.add_argument("--feishu", "--fs", dest="feishu", action="store_true")
    parser.add_argument("--wecom", action="store_true")
    parser.add_argument("--dingtalk", "--dt", dest="dingtalk", action="store_true")
    parser.add_argument("--wechat", action="store_true")
    parser.add_argument("--discord", "--dc", dest="discord", action="store_true")
    parser.add_argument("--sched", action="store_true")
    parser.add_argument("--llm_no", type=int, default=0)
    args = parser.parse_args()

    webcfg.WEB_PORT = args.port
    webcfg.WEB_HOST = args.host

    auto_start = []
    if args.tg:
        auto_start.append("tg")
    if args.qq:
        auto_start.append("qq")
    if args.feishu:
        auto_start.append("feishu")
    if args.wecom:
        auto_start.append("wecom")
    if args.dingtalk:
        auto_start.append("dingtalk")
    if args.wechat:
        auto_start.append("wechat")
    if args.discord:
        auto_start.append("discord")
    if args.sched:
        auto_start.append("scheduler")

    init_app(llm_no=args.llm_no, auto_start=auto_start)

    print(f"\n{'=' * 50}")
    print(f"  GenericAgent Web Panel")
    print(f"  URL: http://{webcfg.WEB_HOST}:{webcfg.WEB_PORT}")
    print(f"  Auth: admin / {webcfg.AUTH_PASSWORD}")
    print(f"  Auto-start services: {auto_start or 'none'}")
    print(f"{'=' * 50}\n")

    app.run(host=webcfg.WEB_HOST, port=webcfg.WEB_PORT, threaded=True)

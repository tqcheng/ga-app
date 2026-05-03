import json
import os
import queue
import sys
import time

from flask import (
    Flask,
    Response,
    jsonify,
    render_template,
    request,
    stream_with_context,
)

script_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.join(os.path.dirname(script_dir), "GenericAgent")
sys.path.insert(0, project_dir)

from .auth import require_login
from .agent_wrapper import AgentWrapper
from .service_manager import ServiceManager

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["SECRET_KEY"] = os.urandom(24).hex()

agent_wrapper = None
service_manager = None


def init_app(llm_no=0, auto_start=None):
    global agent_wrapper, service_manager
    agent_wrapper = AgentWrapper(llm_no=llm_no)
    service_manager = ServiceManager(llm_no=llm_no)

    if auto_start:
        for name in auto_start:
            ok, msg = service_manager.start(name)
            print(f"[Init] Auto-start {name}: {msg}")


def _generate_sse(prompt):
    cmd_result = agent_wrapper.handle_command(prompt)
    if cmd_result is not None:
        yield f"event: next\ndata: {json.dumps({'type': 'command', 'content': cmd_result})}\n\n"
        yield f"event: done\ndata: {json.dumps({'type': 'done', 'content': cmd_result})}\n\n"
        return

    dq = agent_wrapper.chat(prompt)
    try:
        while True:
            item = dq.get()
            if "next" in item:
                content = item["next"]
                yield f"event: next\ndata: {json.dumps({'type': 'next', 'content': content})}\n\n"
            if "done" in item:
                content = item["done"]
                yield f"event: done\ndata: {json.dumps({'type': 'done', 'content': content})}\n\n"
                break
    except GeneratorExit:
        agent_wrapper.abort()


@app.route("/")
@require_login
def index():
    return render_template("index.html")


@app.route("/stream")
@require_login
def stream():
    prompt = request.args.get("prompt", "")
    if not prompt:
        return jsonify({"error": "No prompt provided"}), 400
    return Response(
        stream_with_context(_generate_sse(prompt)),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.route("/api/services")
@require_login
def api_services():
    return jsonify(service_manager.status())


@app.route("/api/services/<name>/start", methods=["POST"])
@require_login
def api_service_start(name):
    ok, msg = service_manager.start(name)
    return jsonify({"success": ok, "message": msg})


@app.route("/api/services/<name>/stop", methods=["POST"])
@require_login
def api_service_stop(name):
    ok, msg = service_manager.stop(name)
    return jsonify({"success": ok, "message": msg})


@app.route("/api/abort", methods=["POST"])
@require_login
def api_abort():
    agent_wrapper.abort()
    return jsonify({"success": True})


@app.route("/api/llms")
@require_login
def api_llms():
    llms = agent_wrapper.list_llms()
    result = [{"index": i, "name": name, "active": active} for i, name, active in llms]
    return jsonify(result)


@app.route("/api/llm/switch", methods=["POST"])
@require_login
def api_llm_switch():
    data = request.get_json(silent=True) or {}
    index = data.get("index", 0)
    try:
        agent_wrapper.switch_llm(int(index))
        name = agent_wrapper.get_llm_name()
        return jsonify({"success": True, "llm": name})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/command", methods=["POST"])
@require_login
def api_command():
    data = request.get_json(silent=True) or {}
    cmd = data.get("cmd", "")
    result = agent_wrapper.handle_command(cmd)
    return jsonify({"result": result})


@app.route("/api/status")
@require_login
def api_status():
    name = agent_wrapper.get_llm_name()
    running = agent_wrapper.agent.is_running if agent_wrapper.agent else False
    return jsonify(
        {
            "llm": name,
            "running": running,
            "uptime": int(time.time() - agent_wrapper._start_time),
            "configured": agent_wrapper.agent is not None,
        }
    )


@app.route("/api/session")
@require_login
def api_session_get():
    return jsonify(agent_wrapper.get_session_params())


@app.route("/api/session", methods=["POST"])
@require_login
def api_session_set():
    data = request.get_json(silent=True) or {}
    key = data.get("key", "")
    value = data.get("value", "")
    if not key:
        return jsonify({"success": False, "error": "Missing key"}), 400
    ok, msg = agent_wrapper.set_session_param(key, value)
    return jsonify({"success": ok, "message": msg})


@app.route("/api/pet", methods=["POST"])
@require_login
def api_pet():
    import subprocess

    pet_path = os.path.join(project_dir, "frontends", "desktop_pet_v2.pyw")
    try:
        kwargs = {}
        if os.name == "nt":
            kwargs["creationflags"] = 0x08000000
        subprocess.Popen([sys.executable, pet_path], **kwargs)
        return jsonify({"success": True, "message": "Desktop pet started"})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/api/tool/reinject", methods=["POST"])
@require_login
def api_tool_reinject():
    ok, msg = agent_wrapper.reinject_tools()
    return jsonify({"success": ok, "message": msg})


@app.route("/api/continue/list")
@require_login
def api_continue_list():
    sessions = agent_wrapper.list_sessions()
    return jsonify({"sessions": sessions})


@app.route("/api/continue/restore", methods=["POST"])
@require_login
def api_continue_restore():
    data = request.get_json(silent=True) or {}
    index = data.get("index", 0)
    ok, msg, history, path = agent_wrapper.restore_session(int(index))
    return jsonify({"success": ok, "message": msg, "messages": history, "path": path})


@app.route("/api/continue/delete", methods=["POST"])
@require_login
def api_continue_delete():
    data = request.get_json(silent=True) or {}
    filename = data.get("path", "")
    if not filename:
        return jsonify({"success": False, "message": "Missing path"}), 400
    ok, msg = agent_wrapper.delete_session(filename)
    return jsonify({"success": ok, "message": msg})


@app.route("/api/files")
@require_login
def api_files():
    import glob

    q = request.args.get("q", "")
    base = project_dir
    if q.startswith("/"):
        base = "/"
    prefix = os.path.join(base, q) if not q.startswith("/") else q
    prefix = os.path.normpath(prefix)
    if not prefix.endswith(os.sep) and not os.path.isdir(prefix):
        prefix = os.path.dirname(prefix) + os.sep
    if not os.path.isdir(prefix):
        return jsonify({"files": []})
    try:
        items = []
        for name in sorted(os.listdir(prefix)):
            if name.startswith("."):
                continue
            p = os.path.join(prefix, name)
            rel = os.path.relpath(p, project_dir)
            if rel.startswith(".."):
                rel = p
            items.append({"name": name, "path": rel, "is_dir": os.path.isdir(p)})
        return jsonify({"files": items[:50]})
    except Exception:
        return jsonify({"files": []})

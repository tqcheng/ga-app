import atexit
import os
import subprocess
import sys

script_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.join(os.path.dirname(script_dir), "GenericAgent")
sys.path.insert(0, project_dir)

frontends_dir = os.path.join(project_dir, "frontends")

_SERVICE_SCRIPTS = {
    "tg": os.path.join(frontends_dir, "tgapp.py"),
    "qq": os.path.join(frontends_dir, "qqapp.py"),
    "feishu": os.path.join(frontends_dir, "fsapp.py"),
    "wecom": os.path.join(frontends_dir, "wecomapp.py"),
    "dingtalk": os.path.join(frontends_dir, "dingtalkapp.py"),
    "wechat": os.path.join(frontends_dir, "wechatapp.py"),
    "discord": os.path.join(frontends_dir, "dcapp.py"),
    "scheduler": None,
}


class ServiceManager:
    def __init__(self, llm_no=0):
        self.llm_no = llm_no
        self._procs = {}

    def _popen_kwargs(self):
        if os.name == "nt":
            return {"creationflags": 0x08000000}
        return {}

    def start(self, name):
        if name not in _SERVICE_SCRIPTS:
            return False, f"Unknown service: {name}"

        if self.is_running(name):
            return False, f"Service {name} is already running"

        try:
            if name == "scheduler":
                cmd = [
                    sys.executable,
                    os.path.join(project_dir, "agentmain.py"),
                    "--reflect",
                    os.path.join(project_dir, "reflect", "scheduler.py"),
                    "--llm_no",
                    str(self.llm_no),
                ]
            else:
                script_path = _SERVICE_SCRIPTS[name]
                cmd = [sys.executable, script_path]

            proc = subprocess.Popen(cmd, **self._popen_kwargs())
            self._procs[name] = proc
            atexit.register(proc.kill)
            return True, f"Service {name} started (PID: {proc.pid})"
        except Exception as e:
            return False, f"Failed to start {name}: {e}"

    def stop(self, name):
        if name not in self._procs or self._procs[name] is None:
            return False, f"Service {name} is not running"

        proc = self._procs[name]
        try:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        except Exception as e:
            return False, f"Failed to stop {name}: {e}"
        finally:
            self._procs[name] = None

        return True, f"Service {name} stopped"

    def is_running(self, name):
        proc = self._procs.get(name)
        if proc is None:
            return False
        return proc.poll() is None

    def status(self):
        result = {}
        for name in _SERVICE_SCRIPTS:
            proc = self._procs.get(name)
            running = proc is not None and proc.poll() is None
            result[name] = {
                "running": running,
                "pid": proc.pid if running else None,
            }
        return result

    def stop_all(self):
        for name in list(self._procs):
            if self.is_running(name):
                self.stop(name)

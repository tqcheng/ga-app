import json
import os
import queue
import sys
import threading
import time

script_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.join(os.path.dirname(script_dir), "GenericAgent")
sys.path.insert(0, project_dir)

from agentmain import GeneraticAgent


class AgentWrapper:
    def __init__(self, llm_no=0):
        self._start_time = time.time()
        self.agent = None
        try:
            self.agent = GeneraticAgent()
            # strip failed mixin dicts (no .backend, would crash agent.run())
            self.agent.llmclients = [
                c for c in self.agent.llmclients if hasattr(c, "backend")
            ]
            if not self.agent.llmclients:
                raise RuntimeError("No valid LLM sessions available")
            self.agent.llm_no = llm_no % len(self.agent.llmclients)
            self.agent.llmclient = self.agent.llmclients[self.agent.llm_no]
            self.agent.inc_out = True
            t = threading.Thread(target=self.agent.run, daemon=True)
            t.start()
        except Exception as e:
            print(f"[AgentWrapper] Agent init failed: {e}")

    @property
    def _has_agent(self):
        return self.agent is not None and self.agent.llmclient is not None

    def _parse_at_refs(self, prompt):
        import re, mimetypes

        _AT_RE = re.compile(r'@("[^"]+"|\'[^\']+\'|\S+)')
        refs = []
        seen = set()
        for m in _AT_RE.finditer(prompt):
            raw = m.group(1)
            path = raw.strip("\"'")
            if path in seen:
                continue
            seen.add(path)
            if not path or path.startswith("/"):
                abs_path = path
            else:
                abs_path = os.path.join(project_dir, path)
            abs_path = os.path.normpath(abs_path)
            if not os.path.isfile(abs_path):
                refs.append(
                    (
                        m.group(0),
                        f"[文件引用: {path}]\n路径: {abs_path}\n状态: 文件不存在",
                    )
                )
                continue
            size = os.path.getsize(abs_path)
            mime, _ = mimetypes.guess_type(abs_path)
            mime = mime or "application/octet-stream"
            header = f"[文件引用: {os.path.basename(abs_path)}]\n路径: {abs_path}\n大小: {size} bytes\n类型: {mime}"
            if mime.startswith("image/"):
                body = header + "\n（图片文件，请用 file_read 或 vision 工具读取）"
            else:
                try:
                    with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
                        content = f.read()
                    max_inline = 8000
                    if len(content) > max_inline:
                        content = (
                            content[:max_inline]
                            + f"\n... (共 {len(content)} 字符，已截断，请用 file_read 读取完整内容)"
                        )
                    body = header + f"\n内容:\n```\n{content}\n```"
                except Exception as e:
                    body = header + f"\n（读取失败: {e}）"
            refs.append((m.group(0), body))
        for marker, replacement in refs:
            prompt = prompt.replace(marker, replacement, 1)
        return prompt

    def chat(self, prompt):
        if not self._has_agent:
            q = queue.Queue()
            q.put(
                {
                    "done": "Agent not configured. Please set up mykey.py/mykey.json with valid API keys."
                }
            )
            return q
        prompt = self._parse_at_refs(prompt)
        return self.agent.put_task(prompt, source="web")

    def abort(self):
        if self.agent:
            self.agent.abort()

    def switch_llm(self, index):
        if self.agent:
            self.agent.next_llm(index)

    def list_llms(self):
        if self.agent:
            return self.agent.list_llms()
        return [(0, "Not configured", True)]

    def get_llm_name(self):
        if self.agent and self.agent.llmclient:
            return self.agent.get_llm_name()
        return "Not configured"

    def new_chat(self):
        if self.agent:
            self.agent.abort()
            self.agent.history = []
            for client in self.agent.llmclients:
                if hasattr(client, "backend"):
                    client.backend.history = []
                    client.last_tools = ""
        return "New chat started"

    def handle_command(self, cmd):
        import re

        cmd = cmd.strip()
        if not cmd.startswith("/"):
            return None

        if cmd == "/new":
            return self.new_chat()

        if cmd == "/help":
            return (
                "Commands:\n"
                "  /new          - Start a new chat\n"
                "  /llm          - List available LLMs\n"
                "  /llm N        - Switch to LLM N\n"
                "  /status       - Show agent status\n"
                "  /stop         - Abort current task\n"
                "  /session.K=V  - Set session parameter (temperature, max_tokens, etc.)\n"
                "  /resume       - Scan and resume past sessions\n"
                "  @path          - Reference file in prompt (e.g. @./config.py)"
            )

        if re.match(r"/llm\s+\d+", cmd):
            n = int(cmd.split()[1])
            self.switch_llm(n)
            return f"Switched to LLM: {self.get_llm_name()}"

        if cmd == "/llm":
            llms = self.list_llms()
            lines = [
                f"{i}: {name} {'(active)' if active else ''}"
                for i, name, active in llms
            ]
            return "LLMs:\n" + "\n".join(lines)

        if cmd == "/status":
            name = self.get_llm_name()
            uptime = int(time.time() - self._start_time)
            running = self.agent.is_running
            return f"LLM: {name}\nRunning: {running}\nUptime: {uptime}s"

        if cmd == "/stop":
            self.agent.abort()
            return "Task aborted"

        if re.match(r"/continue\b", cmd):
            m = re.match(r"/continue\s*(\d+)", cmd)
            if m:
                idx = int(m.group(1)) - 1
                from frontends.continue_cmd import list_sessions as _cmd_list

                sessions = _cmd_list(exclude_pid=os.getpid())
                if 0 <= idx < len(sessions):
                    ok, msg, _, _ = self.restore_session(idx)
                    return msg
                return "Index out of range. Use /continue to list sessions."
            else:
                sessions = self.list_sessions()
                if not sessions:
                    return "No past sessions found."
                lines = ["Past sessions (click in right panel or /continue N):", ""]
                for i, s in enumerate(sessions, 1):
                    lines.append(
                        f"{i}. {s['time']} · {s['n_rounds']} rounds · {s['preview']}"
                    )
                return "\n".join(lines)

        return None

    def reinject_tools(self):
        path = os.path.join(project_dir, "assets", "tool_usable_history.json")
        if not os.path.exists(path):
            return False, "tool_usable_history.json not found"
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if self.agent and self.agent.llmclient:
                self.agent.llmclient.last_tools = ""
                self.agent.llmclient.backend.history.extend(data)
            return True, f"Tools reinjected ({len(data)} records)"
        except Exception as e:
            return False, str(e)

    def get_session_params(self):
        if not self._has_agent:
            return {}
        b = self.agent.llmclient.backend
        return {
            "temperature": getattr(b, "temperature", None),
            "max_tokens": getattr(b, "max_tokens", None),
            "thinking_type": getattr(b, "thinking_type", None),
            "reasoning_effort": getattr(b, "reasoning_effort", None),
            "extra_sys_prompt": getattr(b, "extra_sys_prompt", None),
        }

    def set_session_param(self, key, value):
        if not self._has_agent:
            return False, "Agent not configured"
        b = self.agent.llmclient.backend
        if not hasattr(b, key):
            return False, f"Unknown parameter: {key}"
        try:
            if key in ("temperature",):
                value = float(value)
            elif key in ("max_tokens",):
                value = int(value)
            setattr(b, key, value)
            return True, f"{key} = {value!r}"
        except Exception as e:
            return False, str(e)

    def list_sessions(self):
        try:
            from frontends.continue_cmd import (
                list_sessions as _list,
                _rel_time,
                _pairs,
                _preview_text,
            )
        except Exception:
            return []
        cur_pid = os.getpid()
        cur_tag = f"model_responses_{cur_pid}.txt"
        sessions = _list(exclude_pid=None)  # include current
        result = []
        for i, s in enumerate(sessions[:20]):
            is_current = os.path.basename(s[0]) == cur_tag
            result.append(
                {
                    "index": i,
                    "path": os.path.basename(s[0]),
                    "time": "current" if is_current else _rel_time(s[1]),
                    "preview": (s[2] or "(no preview)").replace("\n", " ")[:60],
                    "n_rounds": s[3],
                    "current": is_current,
                }
            )
        return result

    def restore_session(self, index):
        try:
            from frontends.continue_cmd import (
                list_sessions as _list,
                restore,
                reset_conversation,
                extract_ui_messages,
            )
        except Exception:
            return False, "continue_cmd module not available", None
        if not self.agent:
            return False, "Agent not configured", None
        sessions = _list(exclude_pid=None)
        if index < 0 or index >= len(sessions):
            return False, "Session index out of range", None
        path = sessions[index][0]
        reset_conversation(self.agent)
        msg, is_full = restore(self.agent, path)
        history = extract_ui_messages(path) if is_full else None
        return True, msg, history, os.path.basename(path)

    def delete_session(self, filename):
        path = os.path.join(project_dir, "temp", "model_responses", filename)
        if not os.path.isfile(path):
            return False, "File not found"
        try:
            os.remove(path)
            return True, "Deleted"
        except Exception as e:
            return False, str(e)

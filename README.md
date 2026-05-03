# ga-web

Web-based management panel for [GenericAgent](https://github.com/lsdefine/GenericAgent), providing a browser UI to interact with the agent, manage LLM backends, and control frontend services.

## Features

- **Web Chat UI** — Streaming SSE-based chat with the agent, supporting multi-turn conversation
- **Multi-LLM Support** — Switch between multiple LLM backends at runtime
- **Service Management** — Start/stop frontend services (Telegram, QQ, Feishu, DingTalk, WeChat Work, Discord, and a scheduler) from the web panel
- **Session Persistence** — List, restore, and delete past chat sessions
- **Session Parameters** — Adjust temperature, max_tokens, thinking_type, reasoning_effort, and extra system prompt on the fly
- **File References** — Attach files in prompts using `@path/to/file` syntax
- **Slash Commands** — `/new`, `/llm`, `/status`, `/session.K=V`, etc.
- **Tool Reinjection** — Load `tool_usable_history.json` into the agent's context
- **Desktop Pet** — Launch the desktop pet companion
- **Basic Auth** — HTTP Basic authentication (admin / customizable password)

## Quick Start

### Prerequisites

- Python 3.8+
- [GenericAgent](https://github.com/lsdefine/GenericAgent) installed and configured (API keys in `mykey.py` or `mykey.json`)

### Clone with Submodule

```bash
git clone --recurse-submodules https://github.com/your-repo/ga-web.git
cd ga-web
```

Or if already cloned:

```bash
git submodule update --init --recursive
```

### Install Dependencies

```bash
pip install -r web/requirements.txt
```

### Run

```bash
python webapp.py
```

Default: `http://0.0.0.0:45028` · Login: `admin` / `admin`

### CLI Options

```
python webapp.py --help
```

```
  --port PORT        Web server port (default: 45028)
  --host HOST        Web server host (default: 0.0.0.0)
  --tg               Auto-start Telegram bot
  --qq               Auto-start QQ bot
  --feishu, --fs     Auto-start Feishu bot
  --wecom            Auto-start WeChat Work bot
  --dingtalk, --dt   Auto-start DingTalk bot
  --wechat           Auto-start WeChat bot
  --discord, --dc    Auto-start Discord bot
  --sched            Auto-start scheduler
  --llm_no N         LLM index to use (default: 0)
```

## Configuration

### Authentication

| Method | Details |
|--------|---------|
| `mykey.py` / `mykey.json` | Set `web_password` in your key config |
| Environment variable | `GA_WEB_PASSWORD` |
| Default | `admin` / `admin` |

### LLM Configuration

LLM API keys are configured in the GenericAgent submodule at `GenericAgent/llmcore/mykey.py` or `mykey.json`.

## Project Structure

```
ga-web/
├── webapp.py              # Entry point
├── web/
│   ├── app.py             # Flask routes & SSE streaming
│   ├── auth.py            # HTTP Basic authentication
│   ├── config.py          # Configuration & password handling
│   ├── agent_wrapper.py   # Wraps GenericAgent for web interaction
│   ├── service_manager.py # Manage frontend service processes
│   ├── static/            # CSS & JS assets
│   └── templates/         # Jinja2 templates
└── GenericAgent/          # Git submodule (lsdefine/GenericAgent)
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/stream` | GET | SSE stream for chat (`?prompt=...`) |
| `/api/services` | GET | List service statuses |
| `/api/services/<name>/start` | POST | Start a service |
| `/api/services/<name>/stop` | POST | Stop a service |
| `/api/llms` | GET | List available LLMs |
| `/api/llm/switch` | POST | Switch LLM (`{"index": N}`) |
| `/api/status` | GET | Agent status |
| `/api/session` | GET/POST | Get/set session parameters |
| `/api/command` | POST | Execute slash command (`{"cmd": "/new"}`) |
| `/api/abort` | POST | Abort current task |
| `/api/continue/list` | GET | List past sessions |
| `/api/continue/restore` | POST | Restore a session |
| `/api/continue/delete` | POST | Delete a session file |
| `/api/pet` | POST | Launch desktop pet |
| `/api/tool/reinject` | POST | Reinject tool history |
| `/api/files` | GET | Browse project files (`?q=path`) |

## License

MIT

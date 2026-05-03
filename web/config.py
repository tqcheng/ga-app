import os
import random
import socket
import sys

script_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.join(os.path.dirname(script_dir), "GenericAgent")
sys.path.insert(0, project_dir)

try:
    from llmcore import mykeys
except Exception:
    mykeys = {}

WEB_HOST = "0.0.0.0"
AUTH_USERNAME = "admin"
ALLOWED_IPS = set()
AUTO_START_SERVICES = []
FLASK_THREADED = True


def _get_auth_password():
    pwd = mykeys.get("web_password") if isinstance(mykeys, dict) else None
    if pwd:
        return str(pwd)
    pwd = os.environ.get("GA_WEB_PASSWORD", "")
    if pwd:
        return pwd
    return "admin"


AUTH_PASSWORD = _get_auth_password()


def find_free_port(lo=5000, hi=5999):
    ports = list(range(lo, hi + 1))
    random.shuffle(ports)
    for p in ports:
        try:
            s = socket.socket()
            s.bind(("0.0.0.0", p))
            s.close()
            return p
        except OSError:
            continue
    raise RuntimeError(f"No free port in {lo}-{hi}")


WEB_PORT = 45028

import functools

from flask import request, Response
from werkzeug.security import check_password_hash, generate_password_hash

from .config import AUTH_USERNAME, AUTH_PASSWORD, ALLOWED_IPS

_PASSWORD_HASH = generate_password_hash(AUTH_PASSWORD)


def check_auth(username, password):
    return username == AUTH_USERNAME and check_password_hash(_PASSWORD_HASH, password)


def require_login(f):
    @functools.wraps(f)
    def decorated(*args, **kwargs):
        if ALLOWED_IPS:
            client_ip = request.remote_addr
            if client_ip not in ALLOWED_IPS:
                return Response('Forbidden', 403)

        auth = request.authorization
        if not auth or not check_auth(auth.username, auth.password):
            return Response(
                'Could not verify your access level for that URL.\n'
                'You have to login with proper credentials',
                401,
                {'WWW-Authenticate': 'Basic realm="GenericAgent Web"'}
            )
        return f(*args, **kwargs)
    return decorated

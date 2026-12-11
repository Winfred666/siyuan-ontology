"""Explicit command runtime routes from ONTOLOGY_RUNTIME_ROUTES."""
import json
import re
import sys


def runtime_routes(raw, warn=False):
    try:
        routes = json.loads(raw) if raw else None
        if not isinstance(routes, dict) or any(
                not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]*', key)
                or not isinstance(value, str)
                or not re.fullmatch(r'local|(?:ssh|salt-master|salt-ssh):[A-Za-z0-9_][A-Za-z0-9_.@:-]*', value)
                for key, value in routes.items()):
            raise ValueError('expected runtime names mapped to local, ssh:<host>, salt-master:<key> or salt-ssh:<key>')
        return routes
    except (ValueError, TypeError):
        if warn:
            print('WARNING: ONTOLOGY_RUNTIME_ROUTES is unset or invalid; no command routes are enabled.', file=sys.stderr)
        return {}


"""Capture only the host-supplied URI at registration, never infer host identity."""
import os
from functools import wraps
from inspect import signature
from typing import Annotated
from urllib.parse import urlparse

import typer

GUIDANCE = 'Detailed URI from the outermost ADE/agent host: session, issue, thread, comment or run.'


def validate(agent_uri):
    if not isinstance(agent_uri, str) or not agent_uri.strip():
        raise ValueError(GUIDANCE)
    parsed = urlparse(agent_uri)
    if not parsed.scheme or not (parsed.netloc or parsed.path):
        raise ValueError(GUIDANCE)
    return agent_uri


def provenance(*, option=False):
    source = os.environ.get('AGENT_SOURCE_URI')

    def register(function):
        parameters = signature(function)

        @wraps(function)
        def bound(*args, **kwargs):
            if source:
                kwargs['agent_uri'] = source
            return function(*args, **kwargs)

        if source:
            parameters = parameters.replace(parameters=[p for name, p in parameters.parameters.items() if name != 'agent_uri'])
        elif option:
            parameters = parameters.replace(parameters=[
                p.replace(annotation=Annotated[str, typer.Option(help=GUIDANCE)]) if name == 'agent_uri' else p
                for name, p in parameters.parameters.items()])
        else:
            bound.__doc__ = (function.__doc__ or '') + '\n' + GUIDANCE
        bound.__signature__ = parameters
        return bound

    return register

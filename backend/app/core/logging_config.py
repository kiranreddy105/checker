"""Structured logging setup (avoids logging document contents, passwords, or secrets)."""
import logging
import sys
from pythonjsonlogger import json as jsonlogger


def configure_logging(debug: bool = False) -> logging.Logger:
    level = logging.DEBUG if debug else logging.INFO
    root = logging.getLogger("scribeguard")
    root.setLevel(level)

    if not root.handlers:
        handler = logging.StreamHandler(sys.stdout)
        formatter = jsonlogger.JsonFormatter(
            "%(asctime)s %(levelname)s %(name)s %(message)s"
        )
        handler.setFormatter(formatter)
        root.addHandler(handler)

    return root


logger = configure_logging()

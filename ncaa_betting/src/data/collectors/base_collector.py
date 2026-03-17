"""
Base HTTP collector with retry logic, rate limiting, and graceful failure.

All source-specific collectors inherit from BaseCollector.
"""

from __future__ import annotations

import time
import logging
from typing import Optional, Any
from abc import ABC, abstractmethod

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from config.settings import DEFAULT_HEADERS
from src.utils.logging_config import get_logger


class BaseCollector(ABC):
    """Abstract base class for all data collectors."""

    def __init__(
        self,
        base_url: str,
        request_delay: float = 2.0,
        max_retries: int = 3,
    ):
        self.base_url = base_url.rstrip("/")
        self.request_delay = request_delay
        self.logger = get_logger(self.__class__.__name__)
        self._last_request_time: float = 0.0

        # Configure session with retry
        self.session = requests.Session()
        retry = Retry(
            total=max_retries,
            backoff_factor=1.5,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=["GET"],
        )
        adapter = HTTPAdapter(max_retries=retry)
        self.session.mount("https://", adapter)
        self.session.mount("http://", adapter)
        self.session.headers.update(DEFAULT_HEADERS)

    # ─── Rate-limited GET ─────────────────────────────────────────────────────

    def get(
        self,
        url: str,
        params: Optional[dict] = None,
        timeout: int = 30,
        extra_headers: Optional[dict] = None,
    ) -> Optional[requests.Response]:
        """Perform a rate-limited GET request. Returns None on failure."""
        elapsed = time.time() - self._last_request_time
        if elapsed < self.request_delay:
            time.sleep(self.request_delay - elapsed)

        headers = {}
        if extra_headers:
            headers.update(extra_headers)

        try:
            resp = self.session.get(url, params=params, headers=headers, timeout=timeout)
            self._last_request_time = time.time()
            resp.raise_for_status()
            return resp
        except requests.exceptions.HTTPError as e:
            self.logger.warning("HTTP error fetching %s: %s", url, e)
        except requests.exceptions.ConnectionError as e:
            self.logger.warning("Connection error fetching %s: %s", url, e)
        except requests.exceptions.Timeout:
            self.logger.warning("Timeout fetching %s", url)
        except Exception as e:  # noqa: BLE001
            self.logger.error("Unexpected error fetching %s: %s", url, e)
        return None

    # ─── Source availability check ────────────────────────────────────────────

    def is_available(self) -> bool:
        """Ping the base URL to verify the source is reachable."""
        resp = self.get(self.base_url, timeout=5)
        return resp is not None

    @abstractmethod
    def collect(self, **kwargs) -> Any:
        """Subclasses implement their collection logic here."""
        ...

"""
Discord Bot Webhook Sender

Sends events from Django to the Discord Bot webhook server.
Usage:
    from pangcah_accounting.webhook import send_discord_event
    send_discord_event('django', 'test_results', {'total': 10, 'passed': 10})
"""
import logging
import threading
from urllib.request import Request, urlopen
from urllib.error import URLError
import json

from django.conf import settings

logger = logging.getLogger('pangcah.webhook')


def send_discord_event(source: str, signal_type: str, payload: dict):
    """
    Send an event to the Discord Bot webhook server (non-blocking).

    Args:
        source: 'django' | 'github' | 'n8n'
        signal_type: Event type (e.g. 'test_results', 'api_health', 'security_scan')
        payload: Event data dict
    """
    base_url = getattr(settings, 'DISCORD_BOT_WEBHOOK_URL', 'http://localhost:3002')
    url = f"{base_url}/webhook/{source}"

    data = {'signal': signal_type, **payload}

    def _send():
        try:
            req = Request(
                url,
                data=json.dumps(data).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urlopen(req, timeout=5) as resp:
                logger.info('Webhook sent to %s: %s (status=%d)', url, signal_type, resp.status)
        except URLError as e:
            logger.warning('Failed to send webhook to %s: %s', url, e)
        except Exception as e:
            logger.error('Unexpected webhook error: %s', e)

    # Fire and forget — don't block the request
    thread = threading.Thread(target=_send, daemon=True)
    thread.start()

"""
MCP Authentication Middleware for Pangcah Accounting System

Intercepts /api/internal/* requests and validates X-MCP-Secret header.
All other paths pass through unchanged.
"""
import os
import logging
from django.http import JsonResponse

logger = logging.getLogger('pangcah.mcp_auth')


class MCPAuthMiddleware:
    INTERNAL_PATH_PREFIX = '/api/internal/'

    def __init__(self, get_response):
        self.get_response = get_response
        self.mcp_secret = os.environ.get('MCP_INTERNAL_SECRET', '')
        if not self.mcp_secret:
            logger.warning(
                'MCP_INTERNAL_SECRET not set. '
                'All /api/internal/ requests will be rejected.'
            )

    def __call__(self, request):
        if request.path.startswith(self.INTERNAL_PATH_PREFIX):
            provided_secret = request.META.get('HTTP_X_MCP_SECRET', '')

            if not self.mcp_secret:
                logger.error('MCP_INTERNAL_SECRET not configured')
                return JsonResponse(
                    {'error': 'Internal API not configured'},
                    status=503
                )

            if provided_secret != self.mcp_secret:
                logger.warning(
                    'Unauthorized MCP access attempt from %s to %s',
                    request.META.get('REMOTE_ADDR', 'unknown'),
                    request.path
                )
                return JsonResponse(
                    {'error': 'Unauthorized: Invalid or missing X-MCP-Secret'},
                    status=401
                )

            logger.info('MCP request authenticated for %s', request.path)

        return self.get_response(request)

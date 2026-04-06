"""
Internal API endpoints for MCP Server.

Protected by MCPAuthMiddleware (requires X-MCP-Secret header).
All endpoints are read-only — MCP should never write directly.
"""
from django.http import JsonResponse
from django.urls import path


def schema_export(request):
    """Export Django model schema for MCP get_schema_blueprint tool."""
    module = request.GET.get('module', 'expenses')

    # Dynamically load the models module
    try:
        from django.apps import apps
        app_config = apps.get_app_config(module)
        models = app_config.get_models()

        schema = []
        for model in models:
            fields = []
            for field in model._meta.get_fields():
                field_info = {
                    'name': field.name,
                    'type': field.__class__.__name__,
                }
                if hasattr(field, 'max_length') and field.max_length:
                    field_info['max_length'] = field.max_length
                if hasattr(field, 'choices') and field.choices:
                    field_info['choices'] = [c[0] for c in field.choices]
                if hasattr(field, 'related_model') and field.related_model:
                    field_info['related_to'] = field.related_model.__name__
                fields.append(field_info)

            schema.append({
                'model': model.__name__,
                'fields': fields,
            })

        return JsonResponse({'module': module, 'schema': schema})
    except LookupError:
        return JsonResponse({'error': f'Module "{module}" not found'}, status=404)


def metrics(request):
    """Export O11y metrics for n8n / Discord Bot daily reports."""
    from django.db import connection
    from django.contrib.auth import get_user_model

    User = get_user_model()

    result = {
        'users': {
            'total': User.objects.count(),
            'active': User.objects.filter(is_active=True).count(),
        },
    }

    # Expense metrics (if app is available)
    try:
        from apps.expenses.models import Expense, ExpenseSplit
        result['expenses'] = {
            'total_count': Expense.objects.count(),
            'null_amount_count': Expense.objects.filter(amount__isnull=True).count(),
        }
        result['splits'] = {
            'total_count': ExpenseSplit.objects.count(),
        }
    except Exception:
        result['expenses'] = {'error': 'expenses app not available'}

    # Event metrics (if app is available)
    try:
        from apps.events.models import Event
        result['events'] = {
            'total_count': Event.objects.count(),
            'active_count': Event.objects.filter(status='ACTIVE').count(),
            'locked_count': Event.objects.filter(is_locked=True).count(),
        }
    except Exception:
        result['events'] = {'error': 'events app not available'}

    return JsonResponse(result)


def health(request):
    """Internal health check for MCP / monitoring."""
    return JsonResponse({'status': 'ok', 'service': 'pangcah-internal-api'})


# URL patterns for /api/internal/*
internal_urlpatterns = [
    path('schema/', schema_export, name='internal-schema'),
    path('metrics/', metrics, name='internal-metrics'),
    path('health/', health, name='internal-health'),
]

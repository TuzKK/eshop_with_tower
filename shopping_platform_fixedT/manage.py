#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
import sys


def main():
    """Run administrative tasks."""
    
    # 修复 Windows Python 3.13 asyncio 兼容性问题
    if sys.platform == 'win32':
        import types
        if '_overlapped' not in sys.modules:
            mock_overlapped = types.ModuleType('_overlapped')
            mock_overlapped.CreateIoCompletionPort = lambda *args: None
            mock_overlapped.RegisterWaitWithQueue = lambda *args: None
            mock_overlapped.UnregisterWait = lambda *args: None
            mock_overlapped.PostQueuedCompletionStatus = lambda *args: None
            mock_overlapped.GetQueuedCompletionStatus = lambda *args: (0, 0, 0)
            sys.modules['_overlapped'] = mock_overlapped
        import asyncio
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
            
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'ecomm.settings')
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Are you sure it's installed and "
            "available on your PYTHONPATH environment variable? Did you "
            "forget to activate a virtual environment?"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == '__main__':
    main()

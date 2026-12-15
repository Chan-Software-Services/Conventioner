"""Connected apps: Conventioner as the authorization server of its own connector (T847).

An organizer adds ``<API_URL>/mcp`` to Claude or ChatGPT, signs in as themselves, and the AI manages
their markets as that organizer. This package is the authorization server and, in later modules, the
connector it protects. ``config`` is the one variable that turns it on, ``client_documents`` how a
client is read, and ``routes`` the blueprint ``app.py`` registers. See
``docs/implementation/modules/connected-apps.md``.
"""

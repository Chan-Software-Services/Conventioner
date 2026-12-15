"""Connected apps: Conventioner as the authorization server of its own connector (T847).

An organizer connects Claude or ChatGPT to the connector's address, ``<API_URL>/mcp``, by signing in
as themselves and consenting; the connector that would let the AI manage their markets is not built
yet. This package is the authorization server and, in later modules, the
connector it protects. ``config`` is the one variable that turns it on, ``client_documents`` how a
client is read, and ``routes`` the blueprint ``app.py`` registers. See
``docs/implementation/modules/connected-apps.md``.
"""

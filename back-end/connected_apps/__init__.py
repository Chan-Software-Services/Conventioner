"""Connected apps: Conventioner as the authorization server of its own connector (T847).

An organizer connects Claude or ChatGPT to their account by signing in as themselves and consenting;
the connector lets the AI read and set up their markets as them. This package is the
authorization server and the connector it protects. ``config`` is the one variable that turns it
on, ``client_documents`` how a client is read, ``routes`` the blueprint ``app.py`` registers,
and ``connector``, ``tools`` and ``guide`` the connector's server, its tools and its guidance. See
``docs/implementation/modules/connected-apps.md``.
"""

---
layer: implementation
kind: adr
describes:
  - back-end/organization_look.py
status: accepted
---

# An uploaded logo is stored as our own PNG, never as the file that was sent

The node it constrains: [security invariants](../implementation/conventions/security-invariants.md).

## Context

A logo is a file one organization uploads for strangers to download, on public pages and in email.
A floorplan picture is stored as it was sent, a PDF as the PNG pages drawn from it, and the type is read from the bytes.
A picture file can also hold a script, a place, a second picture or more pixels than a server can decode.

## Decision

The upload is judged by its first bytes and its stated size, decoded by the PNG, JPEG and WebP decoders alone, drawn once into at most 256 by 256 pixels, and written as a new PNG with nothing else in it.
[`organization_look.py`](../../back-end/organization_look.py) does this, and only that PNG is stored, in a collection of its own, and only `image/png` is ever answered.
The original is not kept.

## Consequences

- No logo a stranger downloads was written by the uploader, byte for byte.
- One small file is enough for the pages and the email.
- A larger logo later needs the organizer to upload it again.
- An SVG is refused.

## Considered and rejected

- **Storing the file as sent**: every reader would have to be safe against it, forever.
- **Accepting SVG**: it can hold script, and cleaning it is a dependency of its own.
- **A logo by link**: the picture could change or vanish, and each view would tell another host who looked.

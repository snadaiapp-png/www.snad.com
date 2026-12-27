#!/usr/bin/env python3
"""V4.1 §2 — verify the migrate-to-postgres.mjs credential context (booleans only)."""
import re, glob

t = open('/home/z/my-project/apps/web/scripts/migrate-to-postgres.mjs', errors='ignore').read()
m = re.search(r'://([^:\s]+):([^@\s]+)@([^\s/`]+)', t)
pw, host = m.group(2), m.group(3)
print('host_style_is_envvar_or_bracket=', bool(re.match(r'^[$]?[{]?[A-Za-z_][A-Za-z0-9_]*[}]?$', host)))
print('host_chars_are_placeholder_class=', bool(re.match(r'^[^.]+$|^[a-z0-9.-]*host[a-z0-9.-]*$', host, re.I)))
for f in glob.glob('/home/z/my-project/docs/commercial-launch/*.md'):
    d = open(f, errors='ignore').read()
    i = d.find(pw)
    if i >= 0:
        ctx = d[max(0, i - 220):i + 220]
        print('doc_file=', f.split('/')[-1], 'occurrences=', d.count(pw),
              'context_synthetic=', 'synthetic' in ctx.lower(),
              'context_local=', 'local' in ctx.lower(),
              'context_never_printed=', 'never' in ctx.lower())

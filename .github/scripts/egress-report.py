import re, sys
trace, out = sys.argv[1], sys.argv[2]
LOCAL4 = re.compile(r"^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)")
pub, names, dnsfds = {}, set(), set()
def local(ip):
    ip = ip.removeprefix("::ffff:")
    return bool(LOCAL4.match(ip)) or ip in ("::1", "::") or ip.lower().startswith(("fe80", "fc", "fd"))
def qnames(payload):
    try: raw = payload.encode().decode("unicode_escape").encode("latin1")
    except Exception: return
    i, parts = 12, []
    while i < len(raw) and raw[i] and len(parts) < 30:
        l = raw[i]; parts.append(raw[i+1:i+1+l].decode("ascii", "replace")); i += 1 + l
    if parts: names.add(".".join(parts))
for line in open(trace, errors="ignore"):
    pm = re.match(r"^(\d+)\s+", line); pid = pm.group(1) if pm else "0"
    m = re.search(r'connect\((\d+), \{sa_family=AF_INET6?, sin6?_port=htons\((\d+)\).*?inet_(?:addr|pton)\((?:AF_INET6, )?"([^"]+)"', line)
    if m:
        fd, port, ip = m.groups()
        if port == "53": dnsfds.add((pid, fd))
        if not local(ip): pub[f"{ip}:{port}"] = pub.get(f"{ip}:{port}", 0) + 1
        continue
    s = re.search(r"(sendto|sendmsg|sendmmsg|send|write)\((\d+), (.*)", line)
    if s and ((pid, s.group(2)) in dnsfds or "htons(53)" in s.group(3)):
        for q in re.findall(r'"((?:\\.|[^"\\])*)"', s.group(3)): qnames(q)
print("  verbindingen naar internet:", ", ".join(f"{k} ({v}x)" for k, v in sorted(pub.items())) or "GEEN")
print("  DNS-opvragingen:", ", ".join(sorted(names)) or "GEEN")
open(out, "w").write(f"{len(pub)} {len(names)}\n")

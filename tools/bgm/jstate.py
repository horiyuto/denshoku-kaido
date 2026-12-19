import re, struct
T = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+"
def jdec(s):
    size, data = s.split('.', 1)
    size = int(size); out = bytearray(size); bit = 0
    for ch in data:
        v = T.index(ch)
        for b in range(6):
            if bit >= size*8: break
            if v >> b & 1: out[bit>>3] |= 1 << (bit & 7)
            bit += 1
    return bytes(out)
def jenc(b):
    n = len(b); nchars = (n*8 + 5)//6
    out = []
    for i in range(nchars):
        v = 0
        for k in range(6):
            bit = i*6 + k
            if bit < n*8 and (b[bit>>3] >> (bit & 7)) & 1: v |= 1 << k
        out.append(T[v])
    return f"{n}." + ''.join(out)
def get_component(raw):
    xml = raw[raw.index(b'<?xml'):].decode('utf8')
    m = re.search(r'<IComponent>(.*?)</IComponent>', xml, re.S)
    return jdec(m.group(1).strip())
def set_component(raw, comp):
    head = raw[:raw.index(b'<?xml')]
    xml = raw[raw.index(b'<?xml'):].decode('utf8')
    xml = re.sub(r'<IComponent>.*?</IComponent>', lambda m: '<IComponent>' + jenc(comp) + '</IComponent>', xml, flags=re.S)
    xb = xml.encode('utf8')
    # JUCE copyXmlToBinary: magic 'VC2!' + uint32 length + xml + NUL
    if xb[-1:] != b'\x00': xb += b'\x00'
    return b'VC2!' + struct.pack('<I', len(xb)) + xb
def kv_parse(comp):
    hdr = comp[:4]; parts = comp[4:].split(b'\x00')
    return hdr, parts
def kv_set(comp, key, val):
    hdr, parts = kv_parse(comp)
    for i in range(0, len(parts)-1, 2):
        if parts[i] == key: parts[i+1] = val; break
    else: raise KeyError(key)
    return hdr + b'\x00'.join(parts)

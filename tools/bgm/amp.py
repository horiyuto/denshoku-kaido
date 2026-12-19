"""Load AmpliTube 5 presets into a pedalboard-hosted instance by rewriting its VST3 state."""
import re, struct, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from jstate import get_component, set_component
from pedalboard import load_plugin

AT = r'C:\Program Files\Common Files\VST3\AmpliTube 5.vst3\Contents\x86_64-win\AmpliTube 5.vst3'
PRESETS = os.path.expanduser(r'~\Documents\IK Multimedia\AmpliTube 5\Presets')


def _cint(n):
    b = n.to_bytes((n.bit_length() + 7) // 8 or 1, 'little')
    return bytes([len(b)]) + b


def _read_cint(buf, i):
    n = buf[i]
    return int.from_bytes(buf[i + 1:i + 1 + n], 'little'), i + 1 + n


def preset_xml(path):
    x = open(path, 'rb').read().decode('utf8')
    name = os.path.splitext(os.path.basename(path))[0]
    x = re.sub(r'^\s*<\?xml[^>]*\?>\s*', '', x)
    head = f'<Program PresetName="{name}" PresetPath="{path}"'
    x = re.sub(r'<Preset\b', lambda _: head, x, count=1)
    x = re.sub(r'</Preset>\s*$', lambda _: '</Program>', x.strip())
    return ('<?xml version="1.0" encoding="UTF-8" ?>' + x).encode('utf8')


def with_preset(comp, xml):
    key = b'PresetData\x00'
    k = comp.index(key) + len(key)
    size, j = _read_cint(comp, k)
    assert comp[j] == 8, comp[j]
    new_var = bytes([8]) + xml
    comp2 = comp[:k] + _cint(len(new_var)) + new_var + comp[j + size:]
    # fix FBCh chunk size and CcnK byte size (big-endian)
    delta = len(comp2) - len(comp)
    c = comp2.index(b'CcnK')
    (bs,) = struct.unpack('>I', comp2[c + 4:c + 8])
    comp2 = comp2[:c + 4] + struct.pack('>I', bs + delta) + comp2[c + 8:]
    f = comp2.index(b'FBCh')
    cs_at = f + 4 + 4 + 4 + 4 + 128
    (cs,) = struct.unpack('>I', comp2[cs_at:cs_at + 4])
    comp2 = comp2[:cs_at] + struct.pack('>I', cs + delta) + comp2[cs_at + 4:]
    return comp2


def amplitube(preset):
    p = load_plugin(AT)
    path = preset if os.path.isabs(preset) else os.path.join(PRESETS, preset)
    raw = p.raw_state
    p.raw_state = set_component(raw, with_preset(get_component(raw), preset_xml(path)))
    got = get_component(p.raw_state)
    name = os.path.splitext(os.path.basename(path))[0]
    ok = f'PresetName="{name}"'.encode() in got
    return p, ok

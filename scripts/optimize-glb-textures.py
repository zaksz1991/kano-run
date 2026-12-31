#!/usr/bin/env python3
"""
Shrinks oversized textures inside the game's .glb models, in place.

Why: a phone keeps every texture in graphics memory with its smaller copies (mipmaps), so a
1024x1024 picture costs 5.6 MB and a 2048x2048 one 22 MB, whatever it looks like on screen.
Phones show a person or a car only 30-150 px tall, so 512x512 is plenty. The models, meshes,
animations and materials are not touched; only the picture inside is resized (same format:
JPEG stays JPEG, PNG stays PNG, transparency is kept).

    python3 scripts/optimize-glb-textures.py            show what would change
    python3 scripts/optimize-glb-textures.py --write    rewrite the files
    python3 scripts/optimize-glb-textures.py --check    exit 1 if any texture is over its limit

Needs Pillow (pip install pillow). Re-running is safe: a picture already within its limit is left alone.
"""
import glob, io, json, os, struct, sys
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'models')

# Longest side allowed, by folder (first match wins). The player's keke is never touched.
LIMITS = [
    ('vehicles/keke/', None),
    ('characters/', 512),
    ('vehicles/', 512),
    ('environment/', 512),
    ('world/', 1024),
    ('models/', 512),   # the loose models in public/assets/models/models/ (not used by the game yet)
]
MARK = 'kanoTextureDiet'
IMAGE_BUDGET = 1_400_000   # bytes of pictures per model; the test allows 1.5 MB
AO_LIMIT = 512   # ambient-occlusion maps are soft shading; 512 looks identical
JPEG_QUALITY = 86

# Flat pictures (plain colour palettes, soft shading) lose nothing when halved, so they are halved
# again (at most twice, never below 64 px) while the shrunk copy, stretched back up, stays within
# these limits of the original: average difference 0.6 of 255, and 99% of pixels within 6 of 255.
FLAT_MAX_LEVELS = 2
FLAT_MIN_SIDE = 64
FLAT_MEAN_ERR = 0.6
FLAT_P99_ERR = 6.0


def limit_for(rel, is_ao):
    for prefix, cap in LIMITS:
        if rel.startswith(prefix):
            if cap is None:
                return None
            return min(cap, AO_LIMIT) if is_ao else cap
    return min(1024, AO_LIMIT) if is_ao else 1024


def read_glb(path):
    b = open(path, 'rb').read()
    if b[:4] != b'glTF':
        return None
    jl, jt = struct.unpack('<II', b[12:20])
    if jt != 0x4E4F534A:
        return None
    j = json.loads(b[20:20 + jl])
    off = 20 + jl
    if off + 8 > len(b):
        return j, b'', b
    bl, bt = struct.unpack('<II', b[off:off + 8])
    if bt != 0x004E4942 or off + 8 + bl != len(b):
        return None  # unusual layout (extra chunks): leave alone
    return j, b[off + 8:off + 8 + bl], b


def ao_sources(j):
    sources = set()
    for m in j.get('materials', []):
        occ = (m.get('occlusionTexture') or {}).get('index')
        if occ is not None and occ < len(j.get('textures', [])):
            src = j['textures'][occ].get('source')
            if src is not None:
                sources.add(src)
    return sources


def safe_to_rebuild(j):
    if len(j.get('buffers', [])) != 1 or 'uri' in j['buffers'][0]:
        return False
    used = ' '.join(j.get('extensionsRequired', []) + j.get('extensionsUsed', []))
    if 'meshopt' in used or 'draco' in used:
        return False
    views = [bv for bv in j['bufferViews'] if bv]
    spans = sorted((bv.get('byteOffset', 0), bv.get('byteOffset', 0) + bv['byteLength']) for bv in views)
    return all(a[1] <= b[0] for a, b in zip(spans, spans[1:])) and all(bv.get('buffer', 0) == 0 for bv in views)


def encode(im, fmt):
    out = io.BytesIO()
    if fmt == 'JPEG':
        im.convert('RGB').save(out, 'JPEG', quality=JPEG_QUALITY, optimize=True, progressive=False)
    else:
        im.save(out, 'PNG', optimize=True)
    return out.getvalue()


def shrink(im, size):
    """Resize with transparency handled properly (PNG with alpha is shrunk premultiplied)."""
    if im.mode != 'RGB' and ('A' in im.getbands() or im.mode in ('P', 'LA', 'RGBa')):
        return im.convert('RGBA').convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')
    return im.convert('RGB').resize(size, Image.LANCZOS)


def resize_image(data, cap, flat=True):
    """Returns (new_bytes, old_size, new_size, was_over_limit), or None when nothing needs to change."""
    im = Image.open(io.BytesIO(data))
    fmt = im.format
    w, h = im.size
    size = (w, h)
    if max(w, h) > cap:
        scale = cap / max(w, h)
        size = (max(1, round(w * scale)), max(1, round(h * scale)))
        im = shrink(im, size)
    if flat:
        levels = flat_levels(im)
        if levels:
            size = (max(1, size[0] >> levels), max(1, size[1] >> levels))
            im = shrink(im, size)
    if size == (w, h):
        return None
    return encode(im, fmt), (w, h), size, max(w, h) > cap


def flat_levels(im):
    """How many times this picture can be halved with no visible change (0, 1 or 2).
    Transparency counts too: a picture with cut-out edges (leaves, fences) is judged on its alpha."""
    has_alpha = 'A' in im.getbands() or im.mode in ('P', 'LA', 'RGBa') and 'transparency' in im.info or im.mode == 'PA'
    pic = im.convert('RGBA') if has_alpha else im.convert('RGB')
    w, h = pic.size
    ref = np.asarray(pic).astype(np.int16)
    levels = 0
    for level in range(1, FLAT_MAX_LEVELS + 1):
        nw, nh = w >> level, h >> level
        if min(nw, nh) < FLAT_MIN_SIDE:
            break
        back = np.asarray(pic.resize((nw, nh), Image.BOX).resize((w, h), Image.BILINEAR)).astype(np.int16)
        err = np.abs(back - ref)
        if err.mean() <= FLAT_MEAN_ERR and np.percentile(err.max(axis=2), 99) <= FLAT_P99_ERR:
            levels = level
        else:
            break
    return levels


def rebuild(j, binb, replaced):
    j = dict(j)
    asset = dict(j.get('asset') or {'version': '2.0'})
    asset['extras'] = dict(asset.get('extras') or {}, **{MARK: 1})
    j['asset'] = asset
    out = bytearray()
    views = []
    for i, bv in enumerate(j['bufferViews']):
        if not bv:  # an empty slot some exporters leave: keep it so the indexes stay the same
            views.append(bv)
            continue
        start = bv.get('byteOffset', 0)
        data = replaced.get(i, binb[start:start + bv['byteLength']])
        out += b'\0' * ((-len(out)) % 4)
        nbv = dict(bv)
        nbv['byteOffset'] = len(out)
        nbv['byteLength'] = len(data)
        views.append(nbv)
        out += data
    out += b'\0' * ((-len(out)) % 4)
    j['bufferViews'] = views
    j['buffers'] = [dict(j['buffers'][0], byteLength=len(out))]
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    return b'glTF' + struct.pack('<II', 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)


def main():
    write = '--write' in sys.argv
    check = '--check' in sys.argv
    changed = skipped = 0
    before_total = after_total = 0
    over = []
    for path in sorted(glob.glob(os.path.join(ROOT, '**', '*.glb'), recursive=True)):
        rel = os.path.relpath(path, ROOT).replace(os.sep, '/')
        parsed = read_glb(path)
        if not parsed:
            continue
        j, binb, raw = parsed
        aos = ao_sources(j)
        # A file that has been through this script is marked, and is not halved a second time
        # (the flat-picture test is judged against the picture it is given, so repeats would drift).
        already_done = bool(((j.get('asset') or {}).get('extras') or {}).get(MARK))
        # A model with many separate pictures (one per material) can still be heavy after every
        # picture is within its limit. Then all its pictures are halved together, down to 128 px,
        # until the model's pictures fit the phone budget (the same number tests/glb-integrity.test.mjs checks).
        for squeeze in (None, 384, 256, 192, 128):
            replaced, notes = {}, []
            for idx, im in enumerate(j.get('images', [])):
                if 'bufferView' not in im:
                    continue
                cap = limit_for(rel, idx in aos)
                if cap is None:
                    continue  # the player's keke keeps every pixel
                if squeeze is not None:
                    cap = min(cap, squeeze)
                bv = j['bufferViews'][im['bufferView']]
                if not bv:
                    continue
                start = bv.get('byteOffset', 0)
                data = binb[start:start + bv['byteLength']]
                try:
                    res = resize_image(data, cap, flat=not already_done)
                except Exception as error:  # unreadable picture: leave it
                    notes.append(f'  ! image {idx}: {error}')
                    continue
                if res is None:
                    continue
                new, old_size, new_size, was_over = res
                if len(new) > 2 * len(data) + 4096:  # a picture that only gets bigger when shrunk: leave it
                    continue
                if was_over and squeeze is None:
                    over.append(rel)
                replaced[im['bufferView']] = new
                notes.append(f'  image {idx}: {old_size[0]}x{old_size[1]} -> {new_size[0]}x{new_size[1]}  {len(data)//1024} KB -> {len(new)//1024} KB')
            if limit_for(rel, False) is None:
                break
            total_images = 0
            for im in j.get('images', []):
                if 'bufferView' not in im:
                    continue
                bv = j['bufferViews'][im['bufferView']]
                if bv:
                    start = bv.get('byteOffset', 0)
                    total_images += len(replaced.get(im['bufferView'], binb[start:start + bv['byteLength']]))
            if total_images <= IMAGE_BUDGET:
                break
            notes = []
            if squeeze == 128:
                notes.append(f'  ! pictures still {total_images//1024} KB at 128 px')
        if not replaced:
            continue
        if not safe_to_rebuild(j):
            skipped += 1
            print(f'SKIP (layout not safe to rewrite) {rel}')
            continue
        new_glb = rebuild(j, binb, replaced)
        before_total += len(raw)
        after_total += len(new_glb)
        changed += 1
        print(f'{rel}: {len(raw)//1024} KB -> {len(new_glb)//1024} KB')
        for n in notes:
            print(n)
        if write:
            tmp = path + '.tmp'
            open(tmp, 'wb').write(new_glb)
            os.replace(tmp, path)
    verb = 'rewrote' if write else 'would rewrite'
    print(f'\n{verb} {changed} files ({skipped} skipped): {before_total/1e6:.2f} MB -> {after_total/1e6:.2f} MB')
    if check and over:
        print(f'{len(set(over))} files have textures over their limit')
        sys.exit(1)


if __name__ == '__main__':
    main()

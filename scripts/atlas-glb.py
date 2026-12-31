#!/usr/bin/env python3
"""
Turn a static GLB made of many materials into ONE mesh with ONE material and ONE small picture, so it costs
one draw call instead of one per material (a phone's graphics chip pays per draw call, not per triangle).

    python3 scripts/atlas-glb.py IN.glb OUT.glb [--px-per-unit 224]

How: every material's colour (a flat colour, or a picture that repeats across the surface) is painted into one
sheet; each triangle's texture coordinates are moved to its patch on the sheet. A repeating picture is painted
with exactly the repeats the model uses, so nothing visibly changes. Metal and roughness become one average
value (these props are far from the camera, the shine does not matter).

Needs: pip install numpy pillow.  Refused: skinned, animated or morph-target models.
"""
import argparse
import importlib.util
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

_spec = importlib.util.spec_from_file_location('dg', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'decimate-glb.py'))
dg = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dg)


def srgb_to_byte(c):
    c = np.clip(np.asarray(c, dtype=np.float64), 0, 1)
    c = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    return tuple(int(round(v * 255)) for v in c[:3])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--px-per-unit', type=int, default=224, help='picture pixels per texture repeat')
    ap.add_argument('--jpeg-quality', type=int, default=88)
    args = ap.parse_args()
    S = args.px_per_unit
    PAD = 3

    j, binb = dg.read_glb(args.src)
    if j.get('skins') or j.get('animations'):
        raise SystemExit('skinned / animated models are not supported')

    def image_of(tex_index):
        t = j['textures'][tex_index]
        im = j['images'][t['source']]
        bv = j['bufferViews'][im['bufferView']]
        s = bv.get('byteOffset', 0)
        return Image.open(io.BytesIO(binb[s:s + bv['byteLength']])).convert('RGB')

    # ---- gather every mesh node: world matrix, geometry, material ----
    parts = []
    for ni, node in enumerate(j['nodes']):
        if 'mesh' not in node:
            continue
        m = dg.world_matrix(j, ni)
        for pr in j['meshes'][node['mesh']]['primitives']:
            if pr.get('mode', 4) != 4:
                raise SystemExit('only triangle meshes are supported')
            a = pr['attributes']
            pos = dg.accessor(j, binb, a['POSITION']).astype(np.float64)
            nor = dg.accessor(j, binb, a['NORMAL']).astype(np.float64)
            uv = dg.accessor(j, binb, a['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in a else np.zeros((len(pos), 2))
            idx = dg.accessor(j, binb, pr['indices']).astype(np.uint32).reshape(-1)
            pos = pos @ m[:3, :3].T + m[:3, 3]
            nor = nor @ np.linalg.inv(m[:3, :3]).T
            nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
            parts.append((pos, nor, uv, idx, j['materials'][pr.get('material', 0)]))

    # ---- one cell per part on a sheet: textured parts get their exact UV window, flat colours a tiny cell ----
    cells = []
    for pos, nor, uv, idx, mat in parts:
        pm = mat.get('pbrMetallicRoughness', {})
        tex = pm.get('baseColorTexture')
        if tex is not None:
            lo, hi = uv.min(axis=0), uv.max(axis=0)
            w = int(np.ceil((hi[0] - lo[0]) * S)) + 2 * PAD
            h = int(np.ceil((hi[1] - lo[1]) * S)) + 2 * PAD
            cells.append({'kind': 'tex', 'img': image_of(tex['index']), 'lo': lo, 'w': w, 'h': h})
        else:
            col = srgb_to_byte(pm.get('baseColorFactor', [1, 1, 1, 1]))
            cells.append({'kind': 'flat', 'col': col, 'w': 4 + 2 * PAD, 'h': 4 + 2 * PAD})

    # shelf packing, widest atlas side 1024
    order = sorted(range(len(cells)), key=lambda i: -cells[i]['h'])
    W, x, y, rowh = 1024, 0, 0, 0
    for i in order:
        c = cells[i]
        if x + c['w'] > W:
            x, y, rowh = 0, y + rowh, 0
        c['x'], c['y'] = x, y
        x += c['w']
        rowh = max(rowh, c['h'])
    H = 1
    while H < y + rowh:
        H *= 2
    atlas = np.zeros((H, W, 3), dtype=np.uint8)
    atlas[:] = (128, 128, 128)
    for c in cells:
        x0, y0, w, h = c['x'], c['y'], c['w'], c['h']
        if c['kind'] == 'flat':
            atlas[y0:y0 + h, x0:x0 + w] = c['col']
            continue
        tw, th = c['img'].size
        src = np.asarray(c['img'])
        xs = c['lo'][0] + (np.arange(w) - PAD + 0.5) / S      # u across the cell
        ys = c['lo'][1] + (np.arange(h) - PAD + 0.5) / S      # v down the cell
        ix = np.floor((xs % 1.0) * tw).astype(int) % tw
        iy = np.floor((ys % 1.0) * th).astype(int) % th
        atlas[y0:y0 + h, x0:x0 + w] = src[iy][:, ix]

    # ---- merge the geometry with the new texture coordinates ----
    P, N, U, I = [], [], [], []
    base = 0
    for (pos, nor, uv, idx, mat), c in zip(parts, cells):
        if c['kind'] == 'tex':
            u = (c['x'] + PAD + (uv[:, 0] - c['lo'][0]) * S) / W
            v = (c['y'] + PAD + (uv[:, 1] - c['lo'][1]) * S) / H
        else:
            u = np.full(len(pos), (c['x'] + c['w'] / 2) / W)
            v = np.full(len(pos), (c['y'] + c['h'] / 2) / H)
        P.append(pos)
        N.append(nor)
        U.append(np.stack([u, v], axis=1))
        I.append(idx + base)
        base += len(pos)
    pos = np.ascontiguousarray(np.vstack(P), dtype=np.float32)
    nor = np.ascontiguousarray(np.vstack(N), dtype=np.float32)
    uvs = np.ascontiguousarray(np.vstack(U), dtype=np.float32)
    idx = np.concatenate(I).astype(np.uint16 if base <= 65535 else np.uint32)

    # ---- write the GLB ----
    buf = io.BytesIO()
    Image.fromarray(atlas).save(buf, format='JPEG', quality=args.jpeg_quality, optimize=True)
    jpeg = buf.getvalue()
    out = bytearray()
    views = []

    def view(data, target=None):
        out.extend(b'\0' * ((-len(out)) % 4))
        v = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data)}
        if target:
            v['target'] = target
        out.extend(data)
        views.append(v)
        return len(views) - 1

    img_view = view(jpeg)
    accs = []

    def acc(arr, ctype, typ, target, minmax=False):
        a = {'bufferView': view(arr.tobytes(), target), 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
        if minmax:
            a['min'] = [float(v) for v in arr.min(axis=0)]
            a['max'] = [float(v) for v in arr.max(axis=0)]
        accs.append(a)
        return len(accs) - 1

    a_pos = acc(pos, dg.FLOAT, 'VEC3', 34962, True)
    a_nor = acc(nor, dg.FLOAT, 'VEC3', 34962)
    a_uv = acc(uvs, dg.FLOAT, 'VEC2', 34962)
    a_idx = acc(idx.reshape(-1, 1), dg.U16 if idx.dtype == np.uint16 else dg.U32, 'SCALAR', 34963)
    pms = [m.get('pbrMetallicRoughness', {}) for _, _, _, _, m in parts]
    rough = float(np.mean([p.get('roughnessFactor', 1.0) for p in pms]))
    j2 = {
        'asset': {'version': '2.0', 'generator': 'kano atlas-glb.py', 'extras': {'kanoAtlas': 1}},
        'scene': 0, 'scenes': [{'nodes': [0]}],
        'nodes': [{'name': os.path.splitext(os.path.basename(args.dst))[0], 'mesh': 0}],
        'meshes': [{'name': 'stall', 'primitives': [{'attributes': {'POSITION': a_pos, 'NORMAL': a_nor, 'TEXCOORD_0': a_uv}, 'indices': a_idx, 'material': 0, 'mode': 4}]}],
        'materials': [{'name': 'atlas', 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0.05, 'roughnessFactor': round(rough, 2)}}],
        'textures': [{'source': 0, 'sampler': 0}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'images': [{'bufferView': img_view, 'mimeType': 'image/jpeg'}],
        'accessors': accs, 'bufferViews': views,
    }
    out.extend(b'\0' * ((-len(out)) % 4))
    j2['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j2, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    glb = b'glTF' + struct.pack('<II', 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
    open(args.dst, 'wb').write(glb)
    size = pos.max(axis=0) - pos.min(axis=0)
    print(f'{args.src}: {len(parts)} materials -> 1, {len(idx)//3} triangles, atlas {W}x{H}, size {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m, {len(glb)/1024:.0f} KB')


if __name__ == '__main__':
    sys.exit(main())

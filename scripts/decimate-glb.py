#!/usr/bin/env python3
"""
Make a heavy single-mesh GLB light enough for a phone, and put it in metres.

    python3 scripts/decimate-glb.py IN.glb OUT.glb --tris 10000 [--scale 0.01] [--height 1.8]

What it does (and nothing else):
  * bakes the node transforms (Sketchfab exports wrap the mesh in a few rotated/scaled nodes) into the
    vertices, so the file has one node and the model's real size, optionally multiplied by --scale
    (a model built in centimetres needs --scale 0.01) or set to --height metres tall;
  * simplifies the triangles with meshoptimizer, keeping the texture coordinates and normals as part of the
    error, so the painted texture and the shading still line up;
  * drops the TANGENT attribute (three.js works the tangent out itself when a normal map is used);
  * keeps the materials, textures and pictures byte-for-byte.

Needs: pip install meshoptimizer numpy
Files with skins, animations or several meshes are refused (this is for static props, vehicles and standing figures).
"""
import argparse
import json
import struct
import sys

import ctypes
import numpy as np
import meshoptimizer as mo
from meshoptimizer import simplifier as _simp

# The Python wrapper does not declare the C argument types, so a float argument is passed as a double and the
# call fails or reads garbage. Declare them here (these are meshoptimizer's own C signatures).
_cu = ctypes.POINTER(ctypes.c_uint)
_cf = ctypes.POINTER(ctypes.c_float)
_LIB = _simp.lib
_LIB.meshopt_simplifyWithAttributes.argtypes = [_cu, _cu, ctypes.c_size_t, _cf, ctypes.c_size_t, ctypes.c_size_t, _cf, ctypes.c_size_t, _cf, ctypes.c_size_t,
                                                ctypes.POINTER(ctypes.c_ubyte), ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, _cf]
_LIB.meshopt_simplifyWithAttributes.restype = ctypes.c_size_t
_LIB.meshopt_simplify.argtypes = [_cu, _cu, ctypes.c_size_t, _cf, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, _cf]
_LIB.meshopt_simplify.restype = ctypes.c_size_t


def simplify(indices, pos, attrs, weights, target, with_attrs):
    out = np.zeros(len(indices), dtype=np.uint32)
    err = ctypes.c_float(0.0)
    u32 = lambda a: a.ctypes.data_as(_cu)
    f32 = lambda a: a.ctypes.data_as(_cf)
    if with_attrs:
        n = _LIB.meshopt_simplifyWithAttributes(u32(out), u32(indices), len(indices), f32(pos), len(pos), pos.strides[0], f32(attrs), attrs.strides[0],
                                                f32(weights), len(weights), None, target, 1.0, 0, ctypes.byref(err))
    else:
        n = _LIB.meshopt_simplify(u32(out), u32(indices), len(indices), f32(pos), len(pos), pos.strides[0], target, 1.0, 0, ctypes.byref(err))
    return out[:n]

FLOAT, U16, U32 = 5126, 5123, 5125
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
DTYPE = {FLOAT: np.float32, U16: np.uint16, U32: np.uint32}


def read_glb(path):
    d = open(path, 'rb').read()
    assert d[:4] == b'glTF', 'not a GLB'
    n = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + n])
    off = 20 + n
    blen = struct.unpack('<I', d[off:off + 4])[0]
    return j, d[off + 8:off + 8 + blen]


def accessor(j, binb, idx):
    a = j['accessors'][idx]
    bv = j['bufferViews'][a['bufferView']]
    n = NCOMP[a['type']]
    dt = np.dtype(DTYPE[a['componentType']])
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or n * dt.itemsize
    if stride == n * dt.itemsize:
        arr = np.frombuffer(binb, dtype=dt, count=a['count'] * n, offset=start).reshape(a['count'], n)
    else:
        raw = np.frombuffer(binb, dtype=np.uint8, count=stride * (a['count'] - 1) + n * dt.itemsize, offset=start)
        arr = np.stack([np.frombuffer(raw[i * stride:i * stride + n * dt.itemsize].tobytes(), dtype=dt) for i in range(a['count'])])
    if a.get('normalized'):
        raise SystemExit('normalized (quantized) attributes are not supported')
    return arr.copy()


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
    t = np.array(node.get('translation', [0, 0, 0]), dtype=np.float64)
    q = np.array(node.get('rotation', [0, 0, 0, 1]), dtype=np.float64)
    s = np.array(node.get('scale', [1, 1, 1]), dtype=np.float64)
    x, y, z, w = q
    r = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    m = np.eye(4)
    m[:3, :3] = r * s
    m[:3, 3] = t
    return m


def world_matrix(j, mesh_node):
    parent = {}
    for i, n in enumerate(j['nodes']):
        for c in n.get('children', []):
            parent[c] = i
    m = np.eye(4)
    i = mesh_node
    while i is not None:
        m = node_matrix(j['nodes'][i]) @ m
        i = parent.get(i)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--tris', type=int, required=True, help='triangles to aim for')
    ap.add_argument('--scale', type=float, default=1.0, help='multiply the size (0.01 for a model built in centimetres)')
    ap.add_argument('--height', type=float, default=None, help='or: make the model this many metres tall')
    ap.add_argument('--normal-weight', type=float, default=0.5)
    ap.add_argument('--uv-weight', type=float, default=2.0)
    ap.add_argument('--flat', action='store_true', help='hard-edged, palette-coloured model (voxel / low-poly vehicle): weld, simplify, then flat-shade each face')
    args = ap.parse_args()

    j, binb = read_glb(args.src)
    if j.get('skins') or j.get('animations'):
        raise SystemExit('skinned / animated models are not supported')
    if len(j['meshes']) != 1 or len(j['meshes'][0]['primitives']) != 1:
        raise SystemExit('this tool handles one mesh with one primitive')
    prim = j['meshes'][0]['primitives'][0]
    mesh_node = next(i for i, n in enumerate(j['nodes']) if n.get('mesh') == 0)

    pos = accessor(j, binb, prim['attributes']['POSITION']).astype(np.float64)
    nor = accessor(j, binb, prim['attributes']['NORMAL']).astype(np.float64)
    uv = accessor(j, binb, prim['attributes']['TEXCOORD_0']).astype(np.float32)
    idx = accessor(j, binb, prim['indices']).astype(np.uint32).reshape(-1)

    m = world_matrix(j, mesh_node)
    pos = pos @ m[:3, :3].T + m[:3, 3]
    nmat = np.linalg.inv(m[:3, :3]).T
    nor = nor @ nmat.T
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    size_y = pos[:, 1].max() - pos[:, 1].min()
    k = args.scale if args.height is None else args.height / size_y
    pos *= k
    pos32 = np.ascontiguousarray(pos, dtype=np.float32)
    nor32 = np.ascontiguousarray(nor, dtype=np.float32)

    before = len(idx) // 3
    target = max(3, args.tris * 3)
    if args.flat:
        # Hard-edged models store every face corner on its own, so the simplifier sees no connected surface and
        # cannot collapse anything. Weld the corners that share a position and a texture spot first.
        key = np.hstack([np.round(pos32, 5), np.round(uv, 5)])
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1)
        wpos = np.ascontiguousarray(pos32[first])
        wuv = np.ascontiguousarray(uv[first], dtype=np.float32)
        widx = inv[idx].astype(np.uint32).reshape(-1, 3)
        widx = widx[(widx[:, 0] != widx[:, 1]) & (widx[:, 1] != widx[:, 2]) & (widx[:, 0] != widx[:, 2])].reshape(-1)
        weights = np.array([args.uv_weight] * 2, dtype=np.float32)
        out = simplify(np.ascontiguousarray(widx), wpos, wuv, weights, target, True)
        tri = out.reshape(-1, 3)
        a_, b_, c_ = wpos[tri[:, 0]], wpos[tri[:, 1]], wpos[tri[:, 2]]
        fn = np.cross(b_ - a_, c_ - a_)
        fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
        # one vertex per (position, face direction, texture spot): flat shading, shared within a flat panel
        rows = np.hstack([wpos[tri.reshape(-1)], np.repeat(fn, 3, axis=0), wuv[tri.reshape(-1)]]).astype(np.float32)
        uniq, inv2 = np.unique(np.round(rows, 5), axis=0, return_inverse=True)
        inv2 = inv2.reshape(-1)
        first2 = np.zeros(len(uniq), dtype=np.int64)
        first2[inv2[::-1]] = np.arange(len(inv2))[::-1]
        used = np.arange(len(uniq))
        new_pos = np.ascontiguousarray(rows[first2, 0:3])
        new_nor = np.ascontiguousarray(rows[first2, 3:6])
        new_uv = np.ascontiguousarray(rows[first2, 6:8])
        new_idx = inv2.astype(np.uint32)
        pos32 = pos32  # (size report below uses new_pos)
    else:
        attrs = np.ascontiguousarray(np.hstack([nor32, uv]), dtype=np.float32)
        weights = np.array([args.normal_weight] * 3 + [args.uv_weight] * 2, dtype=np.float32)
        out = simplify(idx, pos32, attrs, weights, target, True)
        if len(out) > target * 1.25:  # stuck on texture seams: finish with the position-only simplifier
            out = simplify(np.ascontiguousarray(out), pos32, attrs, weights, target, False)
        used = np.unique(out)
        lut = np.full(len(pos32), -1, dtype=np.int64)
        lut[used] = np.arange(len(used))
        new_idx = lut[out].astype(np.uint32)
        new_pos, new_nor, new_uv = pos32[used], nor32[used], uv[used]
    cached = np.zeros_like(new_idx)
    mo.optimize_vertex_cache(cached, new_idx, vertex_count=len(used))
    new_idx = cached
    after = len(new_idx) // 3

    # ---- write the new file: pictures first (unchanged), then the new geometry ----
    views, images = [], []
    out_bin = bytearray()

    def add_view(data, target_=None):
        out_bin.extend(b'\0' * ((-len(out_bin)) % 4))
        v = {'buffer': 0, 'byteOffset': len(out_bin), 'byteLength': len(data)}
        if target_:
            v['target'] = target_
        out_bin.extend(data)
        views.append(v)
        return len(views) - 1

    for im in j.get('images', []):
        im = dict(im)
        if 'bufferView' in im:
            bv = j['bufferViews'][im['bufferView']]
            s = bv.get('byteOffset', 0)
            im['bufferView'] = add_view(binb[s:s + bv['byteLength']])
        images.append(im)

    accs = []

    def add_acc(arr, ctype, typ, target_, minmax=False):
        vi = add_view(arr.tobytes(), target_)
        a = {'bufferView': vi, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
        if minmax:
            a['min'] = [float(x) for x in arr.min(axis=0)]
            a['max'] = [float(x) for x in arr.max(axis=0)]
        accs.append(a)
        return len(accs) - 1

    a_pos = add_acc(new_pos, FLOAT, 'VEC3', 34962, True)
    a_nor = add_acc(new_nor, FLOAT, 'VEC3', 34962)
    a_uv = add_acc(new_uv, FLOAT, 'VEC2', 34962)
    if len(used) <= 65535:  # 16-bit indices are half the size
        a_idx = add_acc(new_idx.astype(np.uint16).reshape(-1, 1), U16, 'SCALAR', 34963)
    else:
        a_idx = add_acc(new_idx.reshape(-1, 1), U32, 'SCALAR', 34963)

    j2 = {k_: v for k_, v in j.items() if k_ not in ('accessors', 'bufferViews', 'buffers', 'nodes', 'scenes', 'scene', 'meshes', 'images')}
    j2['asset'] = dict(j.get('asset') or {'version': '2.0'}, extras=dict(((j.get('asset') or {}).get('extras') or {}), kanoDecimated=1))
    if images:
        j2['images'] = images
    p2 = {'attributes': {'POSITION': a_pos, 'NORMAL': a_nor, 'TEXCOORD_0': a_uv}, 'indices': a_idx, 'mode': 4}
    if 'material' in prim:
        p2['material'] = prim['material']
    j2['meshes'] = [{'name': j['meshes'][0].get('name', 'mesh'), 'primitives': [p2]}]
    j2['nodes'] = [{'name': j['nodes'][mesh_node].get('name', 'model'), 'mesh': 0}]
    j2['scenes'] = [{'nodes': [0]}]
    j2['scene'] = 0
    j2['accessors'] = accs
    j2['bufferViews'] = views
    out_bin.extend(b'\0' * ((-len(out_bin)) % 4))
    j2['buffers'] = [{'byteLength': len(out_bin)}]
    js = json.dumps(j2, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    total = 12 + 8 + len(js) + 8 + len(out_bin)
    glb = b'glTF' + struct.pack('<II', 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out_bin), 0x004E4942) + bytes(out_bin)
    open(args.dst, 'wb').write(glb)
    size = new_pos.max(axis=0) - new_pos.min(axis=0)
    print(f'{args.src}: {before} -> {after} triangles, {len(pos32)} -> {len(used)} vertices, size {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m, {len(glb)/1024:.0f} KB')


if __name__ == '__main__':
    sys.exit(main())

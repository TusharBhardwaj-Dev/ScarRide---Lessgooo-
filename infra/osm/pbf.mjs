/**
 * A small reader for OpenStreetMap .osm.pbf files (wiki.openstreetmap.org/wiki/PBF_Format):
 * just enough to pick tagged nodes and ways out of a city extract, without extra software.
 */
import { closeSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/** Protobuf fields of a buffer: calls back with the field number and its number or bytes. */
function fields(buf, on) {
  let p = 0;
  const varint = () => {
    let v = 0;
    let m = 1;
    for (;;) {
      const b = buf[p++];
      v += (b & 127) * m;
      if (b < 128) return v;
      m *= 128;
    }
  };
  while (p < buf.length) {
    const key = varint();
    const type = key & 7;
    if (type === 0) on(key >>> 3, varint());
    else if (type === 2) {
      const n = varint();
      on(key >>> 3, buf.subarray(p, p + n));
      p += n;
    } else if (type === 1) p += 8;
    else if (type === 5) p += 4;
    else throw new Error(`Unexpected protobuf wire type ${type}`);
  }
}
/** Packed varints; `signed` undoes zigzag. Numbers stay exact up to 2^53, enough for OSM ids. */
function packed(buf, signed) {
  const out = [];
  let v = 0;
  let m = 1;
  for (const b of buf) {
    v += (b & 127) * m;
    if (b < 128) {
      out.push(signed ? (v % 2 ? -(v + 1) / 2 : v / 2) : v);
      v = 0;
      m = 1;
    } else m *= 128;
  }
  return out;
}

function* blocks(file) {
  const fd = openSync(file, 'r');
  try {
    let at = 0;
    const read = (n) => {
      const b = Buffer.alloc(n);
      const got = readSync(fd, b, 0, n, at);
      at += got;
      return got === n ? b : null;
    };
    for (let size = read(4); size; size = read(4)) {
      let type = '';
      let length = 0;
      fields(read(size.readUInt32BE()), (f, v) => {
        if (f === 1) type = v.toString();
        if (f === 3) length = v;
      });
      let data = null;
      fields(read(length), (f, v) => {
        if (f === 1) data = v;
        if (f === 3) data = inflateSync(v);
      });
      if (!data) throw new Error('Unsupported compression in the .pbf file');
      if (type === 'OSMData') yield data;
    }
  } finally {
    closeSync(fd);
  }
}

/** Walks a file. `node(id, lng, lat, tags|null)`, `way(id, refs, tags|null)`; either may be left out. */
export function readPbf(file, { node, way }) {
  for (const data of blocks(file)) {
    const strings = [];
    const groups = [];
    let granularity = 100;
    let latOffset = 0;
    let lngOffset = 0;
    fields(data, (f, v) => {
      if (f === 1) fields(v, (_, s) => strings.push(s));
      if (f === 2) groups.push(v);
      if (f === 17) granularity = v;
      if (f === 19) latOffset = v;
      if (f === 20) lngOffset = v;
    });
    const text = (i) =>
      typeof strings[i] === 'string' ? strings[i] : (strings[i] = strings[i].toString());
    const degrees = (v, offset) => (offset + granularity * v) / 1e9;
    for (const g of groups)
      fields(g, (kind, v) => {
        if (kind === 1) throw new Error('Plain nodes are not supported, only dense ones');
        if (kind === 2 && node) {
          let ids = [];
          let lats = [];
          let lngs = [];
          let keys = [];
          fields(v, (f, x) => {
            if (f === 1) ids = packed(x, true);
            if (f === 8) lats = packed(x, true);
            if (f === 9) lngs = packed(x, true);
            if (f === 10) keys = packed(x, false);
          });
          let id = 0;
          let lat = 0;
          let lng = 0;
          let k = 0;
          for (let i = 0; i < ids.length; i++) {
            id += ids[i];
            lat += lats[i];
            lng += lngs[i];
            let tags = null;
            while (keys[k]) {
              tags ??= {};
              tags[text(keys[k])] = text(keys[k + 1]);
              k += 2;
            }
            k++;
            node(id, degrees(lng, lngOffset), degrees(lat, latOffset), tags);
          }
        }
        if (kind === 3 && way) {
          let id = 0;
          let keys = [];
          let values = [];
          let refs = [];
          fields(v, (f, x) => {
            if (f === 1) id = x;
            if (f === 2) keys = packed(x, false);
            if (f === 3) values = packed(x, false);
            if (f === 8) refs = packed(x, true);
          });
          let at = 0;
          way(
            id,
            refs.map((r) => (at += r)),
            keys.length
              ? Object.fromEntries(keys.map((key, i) => [text(key), text(values[i])]))
              : null,
          );
        }
      });
  }
}

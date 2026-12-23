// SPDX-License-Identifier: MPL-2.0
// A WebM file (Matroska) of one video track, made of the pieces a VideoEncoder of the browser gives (VP9 or VP8): the videos of the map
// (ui/media.js). The pieces are kept as they come and the file is put together at the end, with the length of the video, a list of where
// each part starts (so a player can jump to any moment) and a new part at every key frame.

// An EBML id is written with its own length marker already in it: 0x1A45DFA3 is four bytes
function idBytes(id) {
  const out = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 255);
  return out;
}

// The size of an element: the shortest form, or one of eight bytes when fixed is asked (a size known only later keeps its room)
function sizeBytes(n, fixed = 0) {
  let len = fixed || 1;
  if (!fixed) while (n >= 2 ** (7 * len) - 1) len++;
  const out = new Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 1 << (8 - len);
  return out;
}

function uintBytes(n, fixed = 0) {
  const out = [];
  let v = Math.max(0, Math.floor(n));
  do { out.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0);
  while (out.length < fixed) out.unshift(0);
  return out;
}

const text = (s) => [...new TextEncoder().encode(s)];
function floatBytes(f) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, f);
  return [...b];
}

// One element: id, size and what it holds (an array of bytes, or a Uint8Array)
function el(id, data) {
  const head = [...idBytes(id), ...sizeBytes(data.length)];
  const out = new Uint8Array(head.length + data.length);
  out.set(head, 0);
  out.set(data, head.length);
  return out;
}
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

const ID = {
  EBML: 0x1A45DFA3, Segment: 0x18538067, SeekHead: 0x114D9B74, Seek: 0x4DBB, SeekID: 0x53AB, SeekPosition: 0x53AC,
  Info: 0x1549A966, TimestampScale: 0x2AD7B1, MuxingApp: 0x4D80, WritingApp: 0x5741, Duration: 0x4489,
  Tracks: 0x1654AE6B, TrackEntry: 0xAE, TrackNumber: 0xD7, TrackUID: 0x73C5, TrackType: 0x83, FlagLacing: 0x9C, CodecID: 0x86,
  DefaultDuration: 0x23E383, Video: 0xE0, PixelWidth: 0xB0, PixelHeight: 0xBA,
  Cluster: 0x1F43B675, Timestamp: 0xE7, SimpleBlock: 0xA3,
  Cues: 0x1C53BB6B, CuePoint: 0xBB, CueTime: 0xB3, CueTrackPositions: 0xB7, CueTrack: 0xF7, CueClusterPosition: 0xF1,
};

export class WebmWriter {
  // codec: 'vp9' or 'vp8'; fps: frames per second
  constructor({ width, height, fps, codec = 'vp9', app = 'SA Map Studio' }) {
    Object.assign(this, { width, height, fps, codec, app });
    this.clusters = [];          // each one: { time (ms), size, data (Blob: the browser puts a long video on the disk) }
    this.blocks = [];            // the pieces of the part being made
    this.clusterTime = 0;
    this.end = 0;                // ms: where the video ends
    this.bytes = 0;
  }

  // One piece of the VideoEncoder (EncodedVideoChunk)
  add(chunk) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    const ms = Math.round(chunk.timestamp / 1000), key = chunk.type === 'key';
    // a new part at every key frame (a player jumps to them) and before the time inside a part passes what it holds (int16)
    if (!this.blocks.length || key || ms - this.clusterTime > 30000) { this.closeCluster(); this.clusterTime = ms; }
    const rel = ms - this.clusterTime;
    const head = [0x81, (rel >> 8) & 255, rel & 255, key ? 0x80 : 0];
    this.blocks.push(el(ID.SimpleBlock, join(new Uint8Array(head), data)));
    this.end = Math.max(this.end, (chunk.timestamp + (chunk.duration || 1e6 / this.fps)) / 1000);
    this.bytes += data.length;
  }

  closeCluster() {
    if (!this.blocks.length) return;
    const bytes = el(ID.Cluster, join(el(ID.Timestamp, uintBytes(this.clusterTime)), ...this.blocks));
    this.clusters.push({ time: this.clusterTime, size: bytes.length, data: new Blob([bytes]) });
    this.blocks = [];
  }

  // The whole file: a Blob
  finish() {
    this.closeCluster();
    const header = el(ID.EBML, [
      ...el(0x4286, [1]), ...el(0x42F7, [1]), ...el(0x42F2, [4]), ...el(0x42F3, [8]),
      ...el(0x4282, text('webm')), ...el(0x4287, [4]), ...el(0x4285, [2]),
    ]);
    const info = el(ID.Info, [
      ...el(ID.TimestampScale, uintBytes(1e6)),
      ...el(ID.MuxingApp, text(this.app)), ...el(ID.WritingApp, text(this.app)),
      ...el(ID.Duration, floatBytes(this.end)),
    ]);
    const tracks = el(ID.Tracks, el(ID.TrackEntry, [
      ...el(ID.TrackNumber, [1]), ...el(ID.TrackUID, [1]), ...el(ID.TrackType, [1]), ...el(ID.FlagLacing, [0]),
      ...el(ID.CodecID, text(this.codec === 'vp8' ? 'V_VP8' : 'V_VP9')),
      ...el(ID.DefaultDuration, uintBytes(Math.round(1e9 / this.fps))),
      ...el(ID.Video, [...el(ID.PixelWidth, uintBytes(this.width)), ...el(ID.PixelHeight, uintBytes(this.height))]),
    ]));
    // where each top part starts, counted from the start of what the Segment holds (fixed sizes: the list has the same length whatever it says)
    const seek = (id, pos) => el(ID.Seek, [...el(ID.SeekID, idBytes(id)), ...el(ID.SeekPosition, uintBytes(pos, 8))]);
    const seekLen = el(ID.SeekHead, join(seek(ID.Info, 0), seek(ID.Tracks, 0), seek(ID.Cues, 0))).length;
    let at = seekLen + info.length + tracks.length;
    const points = [];
    for (const c of this.clusters) { points.push(el(ID.CuePoint, [...el(ID.CueTime, uintBytes(c.time)), ...el(ID.CueTrackPositions, [...el(ID.CueTrack, [1]), ...el(ID.CueClusterPosition, uintBytes(at))])])); at += c.size; }
    const cues = el(ID.Cues, join(...points));
    const seekHead = el(ID.SeekHead, join(seek(ID.Info, seekLen), seek(ID.Tracks, seekLen + info.length), seek(ID.Cues, at)));
    const size = at + cues.length;
    const segHead = new Uint8Array([...idBytes(ID.Segment), ...sizeBytes(size, 8)]);
    return new Blob([header, segHead, seekHead, info, tracks, ...this.clusters.map(c => c.data), cues], { type: 'video/webm' });
  }
}

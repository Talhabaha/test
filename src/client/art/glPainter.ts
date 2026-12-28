import { fontOf, packed, PAVING, writeText, type Corners, type Painter, type Shape } from './painter.ts';
import type { Frame, Sprites, Variant } from './sprites.ts';

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;
layout(location = 1) in vec2 texel;
layout(location = 2) in vec4 color;
layout(location = 3) in vec2 how;
uniform vec4 view;
uniform vec2 sizes[4];
out vec2 uv;
flat out vec4 tint;
flat out int source;
flat out float alpha;
void main() {
  source = int(how.x);
  uv = source < 4 ? texel / sizes[source] : vec2(0.0);
  tint = color;
  alpha = how.y / 255.0;
  gl_Position = vec4(at * view.xy + view.zw, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D actors, town, ground, made;
in vec2 uv;
flat in vec4 tint;
flat in int source;
flat in float alpha;
out vec4 pixel;
void main() {
  vec4 c;
  if (source == 0) c = textureLod(actors, uv, 0.0);
  else if (source == 1) c = textureLod(town, uv, 0.0);
  else if (source == 2) c = textureLod(ground, uv, 0.0);
  else if (source == 3) c = textureLod(made, uv, 0.0);
  else { pixel = vec4(tint.rgb * tint.a, tint.a); return; }
  pixel = vec4(mix(c.rgb, tint.rgb * c.a, tint.a), c.a) * alpha;
}`;

const ACTORS = 0;
const TOWN = 1;
const GROUND = 2;
const MADE = 3;
const SOLID = 4;
const OPAQUE = 255 << 8;
const WORDS = 6; // per corner: x, y, texel x, texel y, color, source and alpha
const MAX_QUADS = 8192;
const SHEET = 2048; // every WebGL 2 device takes at least this
const GAP = 1;

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Height of the text line inside the picture. */
  base: number;
}

/**
 * Collects the whole picture as a list of quads and hands it to the graphics chip in one call.
 * All pictures stay in its memory: the two atlases, the paving, and one sheet filled as shapes and texts first appear.
 */
export class GlPainter implements Painter {
  private readonly gl: WebGL2RenderingContext;
  private readonly tints: Record<Variant, number>;
  private readonly floats: Float32Array;
  private readonly words: Uint32Array;
  private readonly view: WebGLUniformLocation;
  private quads = 0;
  private zoom = 1;
  private readonly slots = new Map<Shape | string, Slot>();
  private shelves: { y: number; h: number; x: number }[] = [];
  private readonly scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;

  constructor(gl: WebGL2RenderingContext, sprites: Sprites) {
    this.gl = gl;
    this.tints = { normal: 0, hit: packed(sprites.tints.hit), frozen: packed(sprites.tints.frozen), wet: packed(sprites.tints.wet), poison: packed(sprites.tints.poison) };
    const memory = new ArrayBuffer(MAX_QUADS * 4 * WORDS * 4);
    this.floats = new Float32Array(memory);
    this.words = new Uint32Array(memory);

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shaders do not work here: ${gl.getProgramInfoLog(program)}`);
    }
    gl.useProgram(program);
    this.view = gl.getUniformLocation(program, 'view')!;

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const sizes: number[] = [];
    const textures: [string, HTMLImageElement | null][] = [['actors', sprites.actors], ['town', sprites.town], ['ground', sprites.ground], ['made', null]];
    textures.forEach(([name, image], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, unit === GROUND ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      else gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SHEET, SHEET);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
      sizes.push(image?.naturalWidth ?? SHEET, image?.naturalHeight ?? SHEET);
    }); // the sheet stays the active one, for adding to it later
    gl.uniform2fv(gl.getUniformLocation(program, 'sizes'), sizes);

    gl.bindVertexArray(gl.createVertexArray());
    const order = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0; i < MAX_QUADS; i++) order.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const stride = WORDS * 4;
    [0, 1, 2, 3].forEach((i) => gl.enableVertexAttribArray(i));
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, stride, 16);
    gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, stride, 20);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  begin(zoom: number, left: number, top: number): void {
    const { gl } = this;
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    this.zoom = zoom;
    this.quads = 0;
    gl.viewport(0, 0, width, height);
    const sx = (2 * zoom) / width;
    const sy = (-2 * zoom) / height;
    gl.uniform4f(this.view, sx, sy, -1 - left * sx, 1 - top * sy);
    gl.clear(gl.COLOR_BUFFER_BIT); // tells phone chips not to load the old picture
  }

  end(): void {
    const { gl } = this;
    if (!this.quads) return;
    gl.bufferData(gl.ARRAY_BUFFER, this.floats.subarray(0, this.quads * 4 * WORDS), gl.STREAM_DRAW);
    gl.drawElements(gl.TRIANGLES, this.quads * 6, gl.UNSIGNED_SHORT, 0);
    this.quads = 0;
  }

  private corner(i: number, x: number, y: number, u: number, v: number, color: number, how: number): void {
    const { floats, words } = this;
    floats[i] = x;
    floats[i + 1] = y;
    floats[i + 2] = u;
    floats[i + 3] = v;
    words[i + 4] = color;
    words[i + 5] = how;
  }

  /** Upright rectangle showing the texels from u, v on, one per picture pixel times k. */
  private box(x: number, y: number, w: number, h: number, u: number, v: number, k: number, color: number, how: number): void {
    if (this.quads === MAX_QUADS) this.end();
    const i = this.quads++ * 4 * WORDS;
    this.corner(i, x, y, u, v, color, how);
    this.corner(i + WORDS, x + w, y, u + w * k, v, color, how);
    this.corner(i + WORDS * 2, x + w, y + h, u + w * k, v + h * k, color, how);
    this.corner(i + WORDS * 3, x, y + h, u, v + h * k, color, how);
  }

  sprite(f: Frame, x: number, y: number, variant: Variant = 'normal', alpha = 1): void {
    const how = (f.atlas === 'town' ? TOWN : ACTORS) | (Math.round(alpha * 255) << 8);
    this.box(x - f.ax, y - f.ay, f.w, f.h, f.x, f.y, 1, this.tints[variant], how);
  }

  picture(shape: Shape, x: number, y: number): void {
    const s = this.slots.get(shape) ?? this.keep(shape, shape, 0);
    this.box(x - s.w / 2, y - s.h / 2, s.w, s.h, s.x, s.y, 1, 0, MADE | OPAQUE);
  }

  rect(x: number, y: number, w: number, h: number, fill: string): void {
    // The paving repeats from the middle of the world on, so its texel is simply the position.
    if (fill === PAVING) this.box(x, y, w, h, x, y, 1, 0, GROUND | OPAQUE);
    else this.box(x, y, w, h, 0, 0, 0, packed(fill), SOLID | OPAQUE);
  }

  quad(c: Corners, fill: string): void {
    this.corners(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], fill);
  }

  private corners(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, fill: string): void {
    if (this.quads === MAX_QUADS) this.end();
    const paving = fill === PAVING;
    const color = paving ? 0 : packed(fill);
    const how = (paving ? GROUND : SOLID) | OPAQUE;
    const i = this.quads++ * 4 * WORDS;
    this.corner(i, ax, ay, ax, ay, color, how);
    this.corner(i + WORDS, bx, by, bx, by, color, how);
    this.corner(i + WORDS * 2, cx, cy, cx, cy, color, how);
    this.corner(i + WORDS * 3, dx, dy, dx, dy, color, how);
  }

  disc(x: number, y: number, r: number, fill: string): void {
    this.band(x, y, 0, r, fill, 1);
  }

  ring(x: number, y: number, r: number, width: number, color: string, share = 1): void {
    this.band(x, y, Math.max(0, r - width / 2), r + width / 2, color, share);
  }

  private band(x: number, y: number, inner: number, outer: number, fill: string, share: number): void {
    const n = Math.max(1, Math.ceil(Math.max(12, Math.min(160, outer)) * share));
    let c = 0;
    let s = -1;
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * share * Math.PI * 2;
      const c2 = Math.sin(a);
      const s2 = -Math.cos(a);
      this.corners(x + c * inner, y + s * inner, x + c * outer, y + s * outer, x + c2 * outer, y + s2 * outer, x + c2 * inner, y + s2 * inner, fill);
      c = c2;
      s = s2;
    }
  }

  text(value: string, x: number, y: number, size: number, alpha = 1): void {
    const pixels = Math.round(size * this.zoom);
    const key = `${pixels} ${value}`;
    const s = this.slots.get(key) ?? this.write(key, value, pixels);
    const { zoom } = this;
    const left = Math.round(x * zoom - s.w / 2) / zoom;
    const top = Math.round(y * zoom - s.base) / zoom;
    this.box(left, top, s.w / zoom, s.h / zoom, s.x, s.y, zoom, 0, MADE | (Math.round(alpha * 255) << 8));
  }

  private write(key: string, value: string, pixels: number): Slot {
    const { scratch } = this;
    scratch.font = fontOf(pixels);
    const width = Math.min(SHEET / 2, Math.ceil(scratch.measureText(value).width + pixels * 0.5) + 2);
    const base = Math.ceil(pixels * 1.1) + 1;
    scratch.canvas.width = width; // also clears it
    scratch.canvas.height = base + Math.ceil(pixels * 0.45);
    writeText(scratch, value, width / 2, base, pixels);
    return this.keep(key, scratch.canvas, base);
  }

  /** Copies a picture to the sheet. When that is full, starts it again with what is needed from then on. */
  private keep(key: Shape | string, source: Shape | HTMLCanvasElement, base: number): Slot {
    const { gl } = this;
    const { width: w, height: h } = source;
    let shelf = this.shelves.find((s) => h <= s.h && h > s.h * 0.6 && s.x + w <= SHEET);
    if (!shelf) {
      const last = this.shelves.at(-1);
      let y = last ? last.y + last.h + GAP : 0;
      if (y + h > SHEET) {
        this.end(); // what was collected so far still needs the old sheet
        this.slots.clear();
        this.shelves = [];
        y = 0;
      }
      shelf = { y, h: Math.min(SHEET - y, Math.ceil(h / 8) * 8), x: 0 };
      this.shelves.push(shelf);
    }
    const slot: Slot = { x: shelf.x, y: shelf.y, w, h, base };
    shelf.x += w + GAP;
    if ('pixels' in source) gl.texSubImage2D(gl.TEXTURE_2D, 0, slot.x, slot.y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(source.pixels.buffer));
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, slot.x, slot.y, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.slots.set(key, slot);
    return slot;
  }
}

// The chroma keyer: a camera's picture with its green (or blue) screen taken out and a background
// put in behind, on the graphics card. Keyed by colour alone, not brightness (Cb and Cr, as a
// broadcast keyer does), against up to two picked colours: the screen and the markers cut in a
// second shade of it (see markers.js), so both go. Spill (the screen's colour bounced onto people)
// is taken out of what's left. The background fills the picture, or is pinned to the wall: a
// homography from the picture to the background, worked out from the markers the camera sees.

const VS = `attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
const FS = `precision highp float;
varying vec2 uv;
uniform sampler2D fr,bg;
uniform vec2 k1,k2;uniform float two,sim,soft,spill,view,hasBg;
uniform mat3 bgm;
vec2 cbcr(vec3 c){float y=dot(c,vec3(.2126,.7152,.0722));return vec2((c.b-y)/1.8556,(c.r-y)/1.5748);}
void main(){
  vec3 c=texture2D(fr,uv).rgb;
  vec2 q=cbcr(c);
  float d=distance(q,k1);
  if(two>.5)d=min(d,distance(q,k2));
  float a=smoothstep(sim,sim+max(soft,.001),d);
  if(view>.5){gl_FragColor=vec4(vec3(a),1.);return;}
  // spill: the screen's colour taken out of what's kept (along the key's direction only)
  vec2 dir=normalize(k1);
  float s=max(0.,dot(q,dir));
  vec2 q2=q-dir*s*spill;
  float y=dot(c,vec3(.2126,.7152,.0722));
  vec3 f=clamp(vec3(y+1.5748*q2.y,y-.18732*q2.x-.46812*q2.y,y+1.8556*q2.x),0.,1.);
  vec3 b=vec3(0.);
  if(hasBg>.5){vec3 h=bgm*vec3(uv,1.);vec2 t=h.xy/h.z;b=(h.z>0.)?texture2D(bg,clamp(t,0.,1.)).rgb:vec3(0.);}
  gl_FragColor=vec4(mix(b,f,a),1.);
}`;

/** Cb, Cr of an [r, g, b] (0–255), as the shader works them out. */
export function cbcr([r, g, b]) {
  const R = r / 255, G = g / 255, B = b / 255, y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  return [(B - y) / 1.8556, (R - y) / 1.5748];
}

export class Keyer {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = (this.gl = this.canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false }));
    if (!gl) {
      // (no graphics card to hand: the same key, worked out on the processor, at a smaller size)
      this.cpu = true;
      return;
    }
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = (this.pr = gl.createProgram());
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['fr', 'bg', 'k1', 'k2', 'two', 'sim', 'soft', 'spill', 'view', 'hasBg', 'bgm']) this.u[n] = gl.getUniformLocation(pr, n);
    const tex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.frTex = tex();
    this.bgTex = tex();
    gl.uniform1i(this.u.fr, 0);
    gl.uniform1i(this.u.bg, 1);
    this.bgFrom = null;
    this.bgStamp = -1;
  }

  /**
   * The keyed picture, the size of the frame.
   * @param frame  a video element, ImageBitmap, VideoFrame or canvas
   * @param o  { k1:[r,g,b], k2?:[r,g,b], sim, soft, spill, bg?:element|bitmap, bgm?:number[9] (picture 0–1 → background 0–1, row-major), matte?:boolean }
   */
  render(frame, o) {
    const fw = frame.displayWidth || frame.videoWidth || frame.width, fh = frame.displayHeight || frame.videoHeight || frame.height;
    if (!fw || !fh) return null;
    if (this.cpu) return this.renderCpu(frame, fw, fh, o);
    const gl = this.gl, cv = this.canvas;
    if (cv.width !== fw || cv.height !== fh) Object.assign(cv, { width: fw, height: fh });
    gl.viewport(0, 0, fw, fh);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frame);
    const bg = o.bg, bgReady = bg && (bg.readyState === undefined ? (bg.complete ?? true) && (bg.naturalWidth || bg.width) : bg.readyState >= 2);
    if (bgReady) {
      // (a still picture goes up once; a video every new frame)
      const stamp = bg.readyState === undefined ? 0 : bg.currentTime;
      if (this.bgFrom !== bg || this.bgStamp !== stamp) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bg);
        this.bgFrom = bg;
        this.bgStamp = stamp;
      }
    }
    const k1 = cbcr(o.k1), k2 = o.k2 ? cbcr(o.k2) : k1;
    gl.uniform2f(this.u.k1, k1[0], k1[1]);
    gl.uniform2f(this.u.k2, k2[0], k2[1]);
    gl.uniform1f(this.u.two, o.k2 ? 1 : 0);
    gl.uniform1f(this.u.sim, o.sim);
    gl.uniform1f(this.u.soft, o.soft);
    gl.uniform1f(this.u.spill, o.spill);
    gl.uniform1f(this.u.view, o.matte ? 1 : 0);
    gl.uniform1f(this.u.hasBg, bgReady ? 1 : 0);
    const m = o.bgm || [1, 0, 0, 0, 1, 0, 0, 0, 1];
    gl.uniformMatrix3fv(this.u.bgm, false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]); // (column by column)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return cv;
  }

  /** The shader's sums, pixel by pixel, at most 640 wide (then stretched back to the frame's size). */
  renderCpu(frame, fw, fh, o) {
    const k = Math.min(1, 640 / fw), w = Math.max(1, Math.round(fw * k)), h = Math.max(1, Math.round(fh * k));
    this.work ||= document.createElement('canvas');
    const wk = this.work, g = wk.getContext('2d', { willReadFrequently: true });
    if (wk.width !== w || wk.height !== h) Object.assign(wk, { width: w, height: h });
    g.drawImage(frame, 0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    const bg = o.bg, bs = bgSize(bg);
    let bd = null, bw = 0, bh = 0;
    if (bs) {
      bw = Math.min(640, bs.w);
      bh = Math.max(1, Math.round((bs.h * bw) / bs.w));
      this.bgc ||= document.createElement('canvas');
      if (this.bgc.width !== bw || this.bgc.height !== bh) Object.assign(this.bgc, { width: bw, height: bh });
      const bgg = this.bgc.getContext('2d', { willReadFrequently: true });
      bgg.drawImage(bg, 0, 0, bw, bh);
      bd = bgg.getImageData(0, 0, bw, bh).data;
    }
    const k1 = cbcr(o.k1), k2 = o.k2 ? cbcr(o.k2) : k1, n1 = Math.hypot(k1[0], k1[1]) || 1, dir = [k1[0] / n1, k1[1] / n1];
    const m = o.bgm || [1, 0, 0, 0, 1, 0, 0, 0, 1], soft = Math.max(o.soft, 0.001);
    const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        const cb = (B - Y) / 1.8556, cr = (R - Y) / 1.5748;
        let dist = Math.hypot(cb - k1[0], cr - k1[1]);
        if (o.k2) dist = Math.min(dist, Math.hypot(cb - k2[0], cr - k2[1]));
        const t = cl((dist - o.sim) / soft), a = t * t * (3 - 2 * t);
        if (o.matte) {
          d[i] = d[i + 1] = d[i + 2] = a * 255;
          continue;
        }
        const sp = Math.max(0, cb * dir[0] + cr * dir[1]) * o.spill, q0 = cb - dir[0] * sp, q1 = cr - dir[1] * sp;
        const f = [cl(Y + 1.5748 * q1), cl(Y - 0.18732 * q0 - 0.46812 * q1), cl(Y + 1.8556 * q0)];
        let b = [0, 0, 0];
        if (bd) {
          const u = (x + 0.5) / w, v = (y + 0.5) / h, z = m[6] * u + m[7] * v + m[8];
          if (z > 0) {
            const bx = Math.min(bw - 1, Math.max(0, Math.floor(((m[0] * u + m[1] * v + m[2]) / z) * bw)));
            const by = Math.min(bh - 1, Math.max(0, Math.floor(((m[3] * u + m[4] * v + m[5]) / z) * bh)));
            const j = (by * bw + bx) * 4;
            b = [bd[j] / 255, bd[j + 1] / 255, bd[j + 2] / 255];
          }
        }
        d[i] = (b[0] + (f[0] - b[0]) * a) * 255;
        d[i + 1] = (b[1] + (f[1] - b[1]) * a) * 255;
        d[i + 2] = (b[2] + (f[2] - b[2]) * a) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    const cv = this.canvas;
    if (cv.width !== fw || cv.height !== fh) Object.assign(cv, { width: fw, height: fh });
    cv.getContext('2d').drawImage(wk, 0, 0, fw, fh);
    return cv;
  }
}

/** A background's size (a picture or a video), or null before it's loaded. */
export function bgSize(bg) {
  const w = bg?.videoWidth || bg?.naturalWidth || bg?.width, h = bg?.videoHeight || bg?.naturalHeight || bg?.height;
  return w && h ? { w, h } : null;
}
/** Picture (0–1) → background (0–1) so the background fills a box of aspect `boxAspect` (zoomed by z, about its middle). */
export function coverMatrix(bgAspect, boxAspect, z = 1) {
  // in the box's units (its width 1): the background's width and height once it covers it
  let bw = 1, bh = 1 / boxAspect;
  if (bgAspect > boxAspect) bw = bh * bgAspect;
  else bh = bw / bgAspect;
  bw *= z;
  bh *= z;
  const sy = 1 / boxAspect; // (the box's height in those units)
  return [1 / bw, 0, 0.5 - 0.5 / bw, 0, sy / bh, 0.5 - (0.5 * sy) / bh, 0, 0, 1];
}

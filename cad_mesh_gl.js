// cad_mesh_gl.js — WebGL2 CAD solid renderer (quaternion-oriented, fwidth edge creases, material contrast, cached VBO)
window.CadMeshGL = (() => {
  const cache = new WeakMap();
  const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNorm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aEdge;
uniform vec3 uPivot; uniform float uYaw,uPitch,uF,uW,uH,uD,uR,uSliceY;
out vec3 vNorm; out vec3 vCol; out vec3 vEdge; out float vWorldY;
void main(){ vec3 dp=aPos-uPivot; float cy=cos(uYaw),sy=sin(uYaw),cp=cos(uPitch),sp=sin(uPitch);
float x1=dp.x*cy-dp.z*sy; float z1=dp.x*sy+dp.z*cy; float y2=dp.y*cp+z1*sp;
float zInto=-dp.y*sp+z1*cp; float d=uD+zInto; float zn=max(0.2,uD*0.01); float zf=max(1000.0,uD*8.0+uR*4.0);
gl_Position=vec4(x1*(2.0*uF/uW),y2*(2.0*uF/uH),((zf+zn)*d-2.0*zf*zn)/(zf-zn),d);
vNorm=aNorm; vCol=aCol; vEdge=aEdge; vWorldY=aPos.y; }`;
  const FS = `#version 300 es
precision highp float; in vec3 vNorm; in vec3 vCol; in vec3 vEdge; in float vWorldY; uniform float uSliceY; out vec4 fragColor;
void main(){ if(vWorldY>uSliceY) discard; vec3 n=normalize(gl_FrontFacing?vNorm:-vNorm);
vec3 keyL=normalize(vec3(0.46,0.82,-0.34)); vec3 fillL=normalize(vec3(-0.62,0.36,0.68));
vec3 hemi=mix(vec3(0.30,0.33,0.38),vec3(0.50,0.52,0.55),n.y*0.5+0.5);
vec3 diff=max(dot(n,keyL),0.0)*vec3(0.62,0.59,0.54)+max(dot(n,fillL),0.0)*vec3(0.16,0.19,0.23);
float spec=pow(max(dot(n,normalize(keyL+vec3(0.0,0.35,-0.9))),0.0),22.0)*0.09;
float edge=0.0;
if(vEdge.z>0.5){ vec2 fw=max(fwidth(vEdge.xy),vec2(1e-4)); vec2 d=min(vEdge.xy,1.0-vEdge.xy)/fw; edge=1.0-smoothstep(0.45,1.35,min(d.x,d.y)); }
else { vec3 bc=vec3(vEdge.x,vEdge.y,1.0-vEdge.x-vEdge.y); vec3 fw=max(fwidth(bc),vec3(1e-4)); vec3 d=bc/fw; edge=1.0-smoothstep(0.45,1.35,min(min(d.x,d.y),d.z)); }
vec3 lit=clamp(vCol*(hemi+diff)+vec3(spec),0.0,1.0)*(1.0-edge*0.27);
fragColor=vec4(lit,1.0); }`;
  function sh(gl, t, s) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }
  function getShape(prefab, shapes) {
    if (shapes && shapes[prefab]) return shapes[prefab];
    const p = (prefab || "").toLowerCase();
    if (p.includes("roof_top") || p.includes("ridge")) return { k: "ridge", s: [2, 0.5, 2], c: [0, 0.25, 0] };
    if (p.includes("wall_roof_top")) return { k: "gable_peak", s: [2, 1, 0.2], c: [0, 0.5, 0] };
    if (p.includes("wall_roof")) return { k: "gable_posx", s: [2, 1, 0.2], c: [0, 0.5, 0] };
    if (p.includes("roof") || p.includes("stair")) return { k: "slope_negz", s: [2, 1, 2], c: [0, 0.5, 0] };
    if (p.includes("floor")) return { k: "box", s: [2, 0.16, 2], c: [0, 0, 0] };
    if (p.includes("wall") || p.includes("door") || p.includes("window") || p.includes("gate")) return { k: "box", s: [2, 2, 0.22], c: [0, 0, 0] };
    if (p.includes("beam")) return { k: "box", s: [2, 0.22, 0.22], c: [0, 0, 0] };
    if (p.includes("pole") || p.includes("pillar")) return { k: "box", s: [0.22, 2, 0.22], c: [0, 0, 0] };
    return { k: "box", s: [0.8, 0.8, 0.8], c: [0, 0, 0] };
  }
  function hex(h) {
    h = (h || "#8899aa").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  function matHex(m, colors) {
    if (m.kind === "npc") return "#34d399";
    if (m.kind === "world_vfx") return "#68d391";
    const p = (m.prefab || "").toLowerCase();
    if (p.includes("crystal")) return "#8be4f8";
    if (p.includes("blackmarble")) return "#525d6b";
    if (p.includes("stone_floor") || p.includes("stone_stair")) return "#cec3b2";
    if (p.includes("stone") || p.includes("hearth")) return "#9aa4ac";
    if (p.includes("darkwood")) return "#875a3c";
    if (p.includes("iron") || p.includes("cage") || p.includes("grate")) return "#7c8d9b";
    if (p.includes("roof_top") || p.includes("ridge")) return "#5aa6d6";
    if (p.includes("wall_roof")) return "#dfb47c";
    if (p.includes("roof")) return "#76c4ef";
    if (p.includes("window")) return "#99d2e2";
    if (p.includes("door") || p.includes("gate") || p.includes("beam") || p.includes("pole") || p.includes("pillar")) return "#b17b4a";
    if (p.includes("floor")) return "#c6965d";
    return (colors && colors[m.category]) || "#d7a86e";
  }
  function render(glCanvas, st) {
    let e = cache.get(glCanvas);
    if (!e) {
      const gl = glCanvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, alpha: true });
      if (!gl) return false;
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, sh(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      const u = {};
      ["uPivot", "uYaw", "uPitch", "uF", "uW", "uH", "uD", "uR", "uSliceY"].forEach(k => u[k] = gl.getUniformLocation(prog, k));
      e = { gl, prog, u, vbo: gl.createBuffer(), version: -1, count: 0 };
      cache.set(glCanvas, e);
    }
    const gl = e.gl, u = e.u, markers = st.markers || [];
    if (st.meshVersion !== e.version) {
      let arr = new Float32Array(Math.max(1024, markers.length * 36) * 12), n = 0;
      const pushV = (p, nm, c, eg) => {
        if (n + 12 > arr.length) { const b = new Float32Array(arr.length * 2); b.set(arr); arr = b; }
        arr[n++] = p[0]; arr[n++] = p[1]; arr[n++] = p[2];
        arr[n++] = nm[0]; arr[n++] = nm[1]; arr[n++] = nm[2];
        arr[n++] = c[0]; arr[n++] = c[1]; arr[n++] = c[2];
        arr[n++] = eg[0]; arr[n++] = eg[1]; arr[n++] = eg[2];
      };
      const norm = (a, b, c) => {
        const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
        const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
        const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
        const l = Math.hypot(nx, ny, nz) || 1;
        return [nx / l, ny / l, nz / l];
      };
      const tri = (a, b, c, col) => {
        const nm = norm(a, b, c);
        pushV(a, nm, col, [1, 0, 0]); pushV(b, nm, col, [0, 1, 0]); pushV(c, nm, col, [0, 0, 0]);
      };
      const quad = (a, b, c, d, col) => {
        const nm = norm(a, b, c);
        pushV(a, nm, col, [0, 0, 1]); pushV(b, nm, col, [1, 0, 1]); pushV(c, nm, col, [1, 1, 1]);
        pushV(a, nm, col, [0, 0, 1]); pushV(c, nm, col, [1, 1, 1]); pushV(d, nm, col, [0, 1, 1]);
      };
      const dark = hex("#141e24"), selC = hex("#fff4b8"), hiC = hex("#ff4d4f");
      let idx = 0;
      for (const m of markers) {
        const kind = m.kind, base = hex(matHex(m, st.colors));
        let col = base;
        if (st.selectedId && m.id === st.selectedId) col = selC;
        else if (st.anyHi && st.isMatch && st.isMatch(m)) col = hiC;
        else if (st.anyHi) col = [base[0] * 0.22 + dark[0] * 0.78, base[1] * 0.22 + dark[1] * 0.78, base[2] * 0.22 + dark[2] * 0.78];
        else { const j = 0.94 + (((idx * 2654435761) >>> 0) % 13) * 0.01; col = [base[0] * j, base[1] * j, base[2] * j]; }
        let qx = 0, qy = 0, qz = 0, qw = 1;
        if (Number.isFinite(m.qx) && Number.isFinite(m.qy) && Number.isFinite(m.qz) && Number.isFinite(m.qw)) {
          const nl = Math.hypot(m.qx, m.qy, m.qz, m.qw);
          if (nl > 1e-6) { qx = m.qx / nl; qy = m.qy / nl; qz = m.qz / nl; qw = m.qw / nl; }
        } else if (m.rot_y) {
          const a = (m.rot_y * Math.PI / 180) * 0.5; qy = Math.sin(a); qw = Math.cos(a);
        }
        const tx = m.lng || 0, ty = m.y || 0, tz = m.lat || 0;
        const tf = (x, y, z) => {
          const ux = 2 * (qy * z - qz * y), uy = 2 * (qz * x - qx * z), uz = 2 * (qx * y - qy * x);
          return [x + qw * ux + qy * uz - qz * uy + tx, y + qw * uy + qz * ux - qx * uz + ty, z + qw * uz + qx * uy - qy * ux + tz];
        };
        if (kind === "npc") {
          const T = tf(0, 1.8, 0), B = tf(0, 0, 0), r = 0.35, ym = 0.9;
          const M0 = tf(r, ym, 0), M1 = tf(0, ym, r), M2 = tf(-r, ym, 0), M3 = tf(0, ym, -r);
          tri(T, M0, M1, col); tri(T, M1, M2, col); tri(T, M2, M3, col); tri(T, M3, M0, col);
          tri(B, M1, M0, col); tri(B, M2, M1, col); tri(B, M3, M2, col); tri(B, M0, M3, col);
          idx++; continue;
        }
        const shp = kind === "world_vfx" ? { k: "box", s: [0.7, 0.7, 0.7], c: [0, 0.35, 0] } : getShape(m.prefab, st.shapes);
        const sx = Math.max(0.08, shp.s[0]), sy = Math.max(0.08, shp.s[1]), sz = Math.max(0.08, shp.s[2]);
        const cx0 = shp.c[0], cy0 = shp.c[1], cz0 = shp.c[2], hx = sx / 2, hy = sy / 2, hz = sz / 2, K = shp.k;
        if (K === "slope_negz" || K === "slope_posz") {
          const t = Math.min(0.22, Math.max(0.14, sy * 0.24));
          const zH = K === "slope_negz" ? cz0 - hz : cz0 + hz, zL = K === "slope_negz" ? cz0 + hz : cz0 - hz;
          const T0 = tf(cx0 - hx, cy0 + hy, zH), T1 = tf(cx0 + hx, cy0 + hy, zH), T2 = tf(cx0 + hx, cy0 - hy, zL), T3 = tf(cx0 - hx, cy0 - hy, zL);
          const B0 = tf(cx0 - hx, cy0 + hy - t, zH), B1 = tf(cx0 + hx, cy0 + hy - t, zH), B2 = tf(cx0 + hx, cy0 - hy - t, zL), B3 = tf(cx0 - hx, cy0 - hy - t, zL);
          quad(T0, T1, T2, T3, col); quad(B3, B2, B1, B0, col);
          quad(T0, B0, B1, T1, col); quad(T2, B2, B3, T3, col); quad(T3, B3, B0, T0, col); quad(T1, B1, B2, T2, col);
        } else if (K === "gable_posx" || K === "gable_negx" || K === "gable_peak") {
          const px = K === "gable_peak" ? cx0 : (K === "gable_posx" ? cx0 + hx : cx0 - hx);
          const F0 = tf(cx0 - hx, cy0 - hy, cz0 - hz), F1 = tf(cx0 + hx, cy0 - hy, cz0 - hz), F2 = tf(px, cy0 + hy, cz0 - hz);
          const B0 = tf(cx0 - hx, cy0 - hy, cz0 + hz), B1 = tf(cx0 + hx, cy0 - hy, cz0 + hz), B2 = tf(px, cy0 + hy, cz0 + hz);
          tri(F0, F1, F2, col); tri(B2, B1, B0, col);
          quad(F0, B0, B1, F1, col); quad(F1, B1, B2, F2, col); quad(F2, B2, B0, F0, col);
        } else if (K === "ridge") {
          const L0 = tf(cx0 - hx, cy0 - hy, cz0 - hz), L1 = tf(cx0 - hx, cy0 - hy, cz0 + hz), L2 = tf(cx0 - hx, cy0 + hy, cz0);
          const R0 = tf(cx0 + hx, cy0 - hy, cz0 - hz), R1 = tf(cx0 + hx, cy0 - hy, cz0 + hz), R2 = tf(cx0 + hx, cy0 + hy, cz0);
          tri(L0, L1, L2, col); tri(R2, R1, R0, col);
          quad(L0, L2, R2, R0, col); quad(L2, L1, R1, R2, col); quad(L0, R0, R1, L1, col);
        } else {
          const P0 = tf(cx0 - hx, cy0 - hy, cz0 - hz), P1 = tf(cx0 + hx, cy0 - hy, cz0 - hz), P2 = tf(cx0 + hx, cy0 - hy, cz0 + hz), P3 = tf(cx0 - hx, cy0 - hy, cz0 + hz);
          const P4 = tf(cx0 - hx, cy0 + hy, cz0 - hz), P5 = tf(cx0 + hx, cy0 + hy, cz0 - hz), P6 = tf(cx0 + hx, cy0 + hy, cz0 + hz), P7 = tf(cx0 - hx, cy0 + hy, cz0 + hz);
          quad(P4, P5, P6, P7, col); quad(P3, P2, P1, P0, col);
          quad(P0, P4, P7, P3, col); quad(P1, P2, P6, P5, col); quad(P0, P1, P5, P4, col); quad(P3, P7, P6, P2, col);
        }
        idx++;
      }
      e.count = n / 12; e.version = st.meshVersion;
      gl.bindBuffer(gl.ARRAY_BUFFER, e.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, arr.subarray(0, n), gl.STATIC_DRAW);
    }
    gl.useProgram(e.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.vbo);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0); gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12); gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 48, 24); gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 48, 36); gl.enableVertexAttribArray(3);
    gl.uniform3f(u.uPivot, st.cx, st.cy, st.cz);
    gl.uniform1f(u.uYaw, st.yaw || 0); gl.uniform1f(u.uPitch, st.pitch || 0);
    gl.uniform1f(u.uF, Math.min(glCanvas.width, glCanvas.height) * 0.98 * (st.zoom || 1));
    gl.uniform1f(u.uW, glCanvas.width); gl.uniform1f(u.uH, glCanvas.height);
    gl.uniform1f(u.uD, st.D); gl.uniform1f(u.uR, st.R);
    gl.uniform1f(u.uSliceY, (Number.isFinite(st.yMax) && st.yMax < st.maxY) ? st.yMax + 0.01 : 1e9);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    if (e.count > 0) gl.drawArrays(gl.TRIANGLES, 0, e.count);
    return true;
  }
  return { render };
})();

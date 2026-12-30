// Brings the still cat picture to life: breathing, head tilt, tail tip and eyelids are inverse image warps in a fragment shader.
export const PICTURE = { width: 1120, height: 701 };

const VERTEX = `
  attribute vec2 corner;
  varying vec2 at;
  void main() {
    at = vec2(corner.x, 1.0 - corner.y) * vec2(${PICTURE.width}.0, ${PICTURE.height}.0);
    gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
  }`;

const FRAGMENT = `
  precision highp float;
  varying vec2 at;
  uniform sampler2D picture;
  uniform float breath, tilt, tail, lids, smile, stretch, paw;

  // Moves both lids of an eye towards one closing line and stretches the fur next to them.
  vec2 eye(vec2 p, vec2 center, float halfWidth, float slope, float above, float below) {
    float u = (p.x - center.x) / halfWidth;
    if (abs(u) >= 1.0) return p;
    float s = sqrt(1.0 - u * u), base = center.y + slope * u;
    float top = base - above * s, bottom = base + below * s;
    float line = mix(top, bottom, 0.66);
    float upper = mix(top, line, lids), lower = mix(bottom, line, lids);
    float over = 22.0, under = 12.0;
    if (p.y > top - over && p.y < upper) p.y = top - over + (p.y - top + over) * over / (upper - top + over);
    else if (p.y >= lower && p.y < bottom + under) p.y = bottom + under - (bottom + under - p.y) * under / (bottom + under - lower);
    return p;
  }

  float bump(vec2 p, vec2 center, vec2 size) {
    vec2 d = (p - center) / size;
    return exp(-dot(d, d));
  }

  void main() {
    vec2 p = at;
    p.y += breath * 7.0 * bump(p, vec2(400.0, 330.0), vec2(270.0, 190.0)) * clamp((640.0 - p.y) / 300.0, 0.0, 1.0);
    p.y += stretch * 21.0 * bump(p, vec2(430.0, 309.0), vec2(260.0, 132.0));
    p.x -= paw * 26.0 * bump(p, vec2(933.0, 608.0), vec2(154.0, 55.0));
    p.y += paw * 11.0 * bump(p, vec2(974.0, 617.0), vec2(112.0, 45.0));
    float angle = tilt * (1.0 - smoothstep(170.0, 330.0, distance(p, vec2(885.0, 200.0))));
    vec2 arm = p - vec2(850.0, 370.0);
    p = vec2(850.0, 370.0) + mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * arm;
    p.y += tail * 13.0 * smoothstep(250.0, 470.0, p.x) * bump(p, vec2(430.0, 612.0), vec2(120.0, 42.0));
    p.y += smile * 5.0 * (bump(p, vec2(902.0, 332.0), vec2(20.0, 12.0)) + bump(p, vec2(978.0, 322.0), vec2(12.0, 12.0)));
    p = eye(p, vec2(866.0, 238.0), 24.0, 5.0, 15.5, 17.5);
    p = eye(p, vec2(964.0, 228.0), 17.5, -5.5, 17.0, 16.5);
    vec2 uv = p / vec2(${PICTURE.width}.0, ${PICTURE.height}.0);
    gl_FragColor = uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ? vec4(0.0) : texture2D(picture, uv);
  }`;

// Returns draw(pose), or null when WebGL is not available.
export function catFigure(canvas, image) {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const places = Object.fromEntries(["breath", "tilt", "tail", "lids", "smile", "stretch", "paw"].map(name => [name, gl.getUniformLocation(program, name)]));
  return pose => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    for (const name in places) gl.uniform1f(places[name], pose[name]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

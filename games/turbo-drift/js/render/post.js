// =============================================================
//  LENS — the last touch on High: vignette, a hint of colour
//  fringing at the edges, fine film grain and a cool night grade.
//  Runs on the HDR image before tone mapping (OutputPass).
// =============================================================

export const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAmount: { value: 1 },
    uNight: { value: 1 }, // the blue-violet shadow grade is for night only
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAmount;
    uniform float uNight;
    varying vec2 vUv;
    float h(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main(){
      vec2 c = vUv - .5;
      float r2 = dot(c, c);
      // colour fringing grows toward the corners
      vec2 off = c * r2 * .012 * uAmount;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + off).b;
      col = max(col, vec3(0.));
      // vignette
      col *= mix(1., smoothstep(.85, .1, r2 * 1.6), .55 * uAmount);
      // night grade: shadows a touch blue-violet
      float l = dot(col, vec3(.2126, .7152, .0722));
      col += vec3(-.004, -.002, .012) * (1. - smoothstep(0., .25, l)) * uAmount * uNight;
      // grain (stronger in the darks)
      float g = h(vUv * 1000. + fract(uTime * 7.31) * 100.) - .5;
      col += g * .018 * uAmount * (1. - smoothstep(0., .6, l));
      gl_FragColor = vec4(max(col, vec3(0.)), 1.);
    }`,
};

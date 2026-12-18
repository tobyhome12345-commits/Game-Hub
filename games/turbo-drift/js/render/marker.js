// =============================================================
//  WAYPOINT MARKER — a tall glowing beam you can see over the roofs
// =============================================================
//  One additive open cylinder (1 draw call): bright at the street,
//  fading out high up, with bands sliding upwards. Hidden when no
//  waypoint is set.
// =============================================================

import { Mesh, CylinderGeometry, ShaderMaterial, AdditiveBlending, DoubleSide, Color } from 'three';

export function createMarker(color = '#ffd23f') {
  const geo = new CylinderGeometry(2.2, 2.2, 160, 24, 1, true);
  geo.translate(0, 80, 0);
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color(color) }, uNear: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vY; varying vec3 vN; varying vec3 vW;
      void main(){
        vY = position.y / 160.;
        vec4 w = modelMatrix * vec4(position, 1.);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uNear;
      varying float vY; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float edge = 1. - abs(dot(normalize(vN), V));
        float core = .35 + .65 * edge * edge;
        float up = pow(1. - clamp(vY, 0., 1.), 2.2);
        float bands = .75 + .25 * sin(vY * 120. - uTime * 6.);
        float k = core * up * bands * uNear;
        gl_FragColor = vec4(uColor * k * 1.4, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    set(w) {
      mesh.visible = !!w;
      if (w) mesh.position.set(w.x, 0, w.z);
    },
    update(dt, camPos) {
      if (!mesh.visible) return;
      mat.uniforms.uTime.value += dt;
      // fade out when you're right next to it (it would fill the screen)
      const d = Math.hypot(camPos.x - mesh.position.x, camPos.z - mesh.position.z);
      mat.uniforms.uNear.value = Math.min(1, Math.max(0.15, (d - 6) / 40));
    },
  };
}

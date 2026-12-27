// Aligned to the local strike of the ice shelf and the prevailing desert
// wind respectively. Project a 3D radial in the body frame, never a camera
// position: the additional features meet across UV seams and at both poles.
export const glacialSlope = (x, y, z) => tidalRelief(
  (-0.619298916*x + 0.785155305*z) * 5920,
  (-0.781805730*x + 0.092271670*y - 0.616656906*z) * 5920,
  (-0.072447591*x - 0.995733869*y - 0.057143745*z - 1) * 5920, true);
export const desertSlope = (x, y, z) => tidalRelief(
  (0.992683521*x - 0.022458100*y - 0.118638365*z) * 6810,
  (0.119385866*x + 0.035532041*y + 0.992211917*z) * 6810,
  (-0.018067732*x - 0.999116163*y + 0.037953252*z - 1) * 6810, false);
function smoothBand(a, b, value) {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function tidalRelief(east, north, depth, ice) {
  const u = (ice ? east : -east * 0.83) + depth * 0.39, v = (ice ? north : north * 1.15) - depth * 0.71;
  const bend = Math.sin(1.45*v + 0.9*u) + 0.43 * Math.sin(3.7*v - 2.2*u);
  const flank = Math.sin(2.04*u + bend*0.25 + 0.15*Math.sin(2.4*v - 1.6*u));
  const fault = Math.sin(1.28*v - 0.55*u - 0.56*bend);
  const split = Math.sin(7.45*v + 5.13*u) * Math.sin(14.5*u - 4.17*v);
  const rough = Math.sin(27.6*u + 5.7*v + bend) * Math.sin(22.1*v - 7.8*u);
  const rock = Math.abs(flank*0.76 + fault*0.19 + split*0.05 + rough*0.012);
  if (ice) {
    // Sharp pressure ridges split by a long, low glacial trough.
    const ridge = smoothBand(0.14, 1.11, rock);
    const serration = 0.5 + 0.28*split + 0.22*rough;
    return ridge * (0.184 + 0.086*serration) + 0.012 * rough*rough * smoothBand(0.08,0.5,rock);
  }
  // Two terraces and an eroded cap. The dune envelope leaves the valley
  // floor passable while layering metre-scale sand over the escarpment.
  const terrace = smoothBand(0.23, 0.49, rock) * 0.052 + smoothBand(0.51,0.76,rock) * 0.091;
  const bed = smoothBand(0.03, 0.5, rock);
  const sand = 0.5 + 0.5*Math.sin(36.8*v + 11.1*u + 2.6*bend + 0.6*rough);
  return terrace * (0.96 + 0.09*split) + bed*(0.008*sand*sand + 0.003*rough*rough);
}

// Optional canonical shader mirror for consumers that displace a mesh.
// In local views the renderer uses the CPU collision vertices directly.
export const tidalTerrainGLSL = /* glsl */ `
#if defined(TIDAL_WORLD) && TIDAL_WORLD > 1
float tidalTerrainKm(vec3 p) {
  #if TIDAL_WORLD == 2
    bool ice = true;
    float east = dot(p,vec3(-0.619298916,0.0,0.785155305))*5920.0;
    float north = dot(p,vec3(-0.781805730,0.092271670,-0.616656906))*5920.0;
    float depth = (dot(p,vec3(-0.072447591,-0.995733869,-0.057143745))-1.0)*5920.0;
  #else
    bool ice = false;
    float east = dot(p,vec3(0.992683521,-0.022458100,-0.118638365))*6810.0;
    float north = dot(p,vec3(0.119385866,0.035532041,0.992211917))*6810.0;
    float depth = (dot(p,vec3(-0.018067732,-0.999116163,0.037953252))-1.0)*6810.0;
  #endif
  float u = (ice ? east : -east * 0.83) + depth * 0.39, v = (ice ? north : north * 1.15) - depth * 0.71;
  float bend = sin(1.45*v + 0.9*u) + 0.43 * sin(3.7*v - 2.2*u);
  float flank = sin(2.04*u + bend*0.25 + 0.15*sin(2.4*v - 1.6*u));
  float fault = sin(1.28*v - 0.55*u - 0.56*bend);
  float split = sin(7.45*v + 5.13*u) * sin(14.5*u - 4.17*v);
  float rough = sin(27.6*u + 5.7*v + bend) * sin(22.1*v - 7.8*u);
  float rock = abs(flank*0.76 + fault*0.19 + split*0.05 + rough*0.012);
  if (ice) {
    // Sharp pressure ridges split by a long, low glacial trough.
    float ridge = smoothstep(0.14, 1.11, rock);
    float serration = 0.5 + 0.28*split + 0.22*rough;
    return ridge * (0.184 + 0.086*serration) + 0.012 * rough*rough * smoothstep(0.08,0.5,rock);
  }
  // Two terraces and an eroded cap. The dune envelope leaves the valley
  // floor passable while layering metre-scale sand over the escarpment.
  float terrace = smoothstep(0.23, 0.49, rock) * 0.052 + smoothstep(0.51,0.76,rock) * 0.091;
  float bed = smoothstep(0.03, 0.5, rock);
  float sand = 0.5 + 0.5*sin(36.8*v + 11.1*u + 2.6*bend + 0.6*rough);
  return terrace * (0.96 + 0.09*split) + bed*(0.008*sand*sand + 0.003*rough*rough);
}
#endif
`;

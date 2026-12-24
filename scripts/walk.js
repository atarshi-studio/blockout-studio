// Upright body: a swept horizontal disk, foot contact and a separate head clearance.
// Solids are oriented strips built alongside the render mesh in blockout.prism.
window.createWalker = function (scene, x, y, z) {
  "use strict";
  const radius = .29, body = 1.90, step = .30, eps = .0001;
  function land(px, py, pz) {
    let support = -Infinity, ceiling = Infinity, center = false, lip = -Infinity;
    for (const [ax, az, ux, uz, len, half, y0, y1, depth, walk] of scene.solids) {
      const u = (px-ax)*ux + (pz-az)*uz;
      const v = Math.abs((pz-az)*ux - (px-ax)*uz);
      const end = Math.max(0, -u, u-len), edge = Math.max(0, v-half);
      if (end*end + edge*edge > radius*radius) continue;
      const h = y0 + (y1-y0)*Math.min(1, Math.max(0, u/len));
      if (walk && h <= py + step + eps && h >= py - step - eps) {
        // Use the foot centre, not the trailing edge, to descend successive stairs.
        if (end <= eps && edge <= eps) {
          center = true;
          support = Math.max(support, h);
        }
      } else if (h > py + eps) {
        // Compare the next tread to the new centre height, not the previous step.
        if (walk && h <= py + 2*step + eps && (end > eps || edge > eps)) {
          lip = Math.max(lip,h);
          continue;
        }
        const under = h - depth - Math.abs(y1-y0)*radius/len;
        if (under <= py + eps) return null;
        ceiling = Math.min(ceiling, under);
      }
    }
    return center && lip <= support + step + eps && support + body <= ceiling + eps ? support : null;
  }
  const foot = land(x, y, z);
  if (foot === null) return null;
  return {x, y:foot, z, move(dx, dz) {
    const n = Math.ceil(Math.hypot(dx, dz)/.055);
    const tryStep = (sx, sz) => {
      const h = land(this.x+sx, this.y, this.z+sz);
      if (h === null) return false;
      this.x += sx; this.z += sz; this.y = h; return true;
    };
    for (let i=0; i<n; i++) {
      if (!tryStep(dx/n,dz/n) && dx && dz) {
        tryStep(dx/n,0); tryStep(0,dz/n);
      }
    }
  }};
};

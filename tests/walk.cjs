// Read the generated ice-station scene from stdin. No packages required.
const assert = require('node:assert/strict');
global.window = global;
require('../scripts/walk.js');
const scene = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
function walk(start, dx, dz, expected) {
  const w = createWalker(scene,...start);
  assert(w, 'cannot stand at ' + start);
  w.move(dx,dz);
  const got = [w.x,w.y,w.z];
  assert(got.every((v,i)=>Math.abs(v-expected[i])<.065), got+' != '+expected);
}
walk([3.5,-6,8.5],40,0,[43.5,0,8.5]);      // ramp and bridge
walk([43.5,0,8.5],-40,0,[3.5,-6,8.5]);
walk([7,-6,15.5],21,0,[28,0,15.5]);         // stairs both ways
walk([29,0,15.5],-17,0,[12,-6,15.5]);
walk([35,-6,16],0,-11,[35,-6,5]);            // underpass
walk([35,0,8.5],0,10,[35,0,10]);             // edge, no teleport
walk([3.5,-6,8.5],0,-10,[3.5,-6,1.35]);     // door
walk([2.5,-6,8.5],0,-9,[2.5,-6,6.35]);      // adjacent wall
assert(!createWalker(scene,35,-4,8.5));        // no floor at this height
assert(!createWalker(scene,620,-55,8));        // backdrop
scene.solids.push([34,8.5,1,0,2,1,-4.2,-4.2,.2,true]);
assert(!createWalker(scene,35,-6,8.5));        // blocked head clearance
console.log('walk passed');

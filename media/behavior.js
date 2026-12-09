'use strict';

// A real usage limit holds every reaction. Ordinary diagnostics still let
// the possum hiss at failures before it lies down again.
function currentPose(errors, reaction, usageLimited = false, demoPose = null) {
  if (demoPose) return demoPose;
  if (usageLimited) return 'dead';
  if (reaction === 'hiss') return 'hiss';
  if (errors > 0 || reaction === 'dead' || reaction === 'limit') return 'dead';
  if (reaction === 'eat') return 'eat';
  return reaction === 'flee' ? 'flee' : 'idle';
}

// Positions use the available travel distance, with 0 and 1 at either edge.
function escapeTarget(position, pointerIsLeft) {
  let direction = pointerIsLeft ? 1 : -1;
  if ((direction > 0 && position > .79) || (direction < 0 && position < .21)) {
    direction *= -1;
  }
  return Math.max(0, Math.min(1, position + direction * .48));
}

const behavior = { currentPose, escapeTarget };
if (typeof module !== 'undefined') module.exports = behavior;
else window.PossumBehavior = behavior;

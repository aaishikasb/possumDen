'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { currentPose, escapeTarget } = require('../media/behavior');

test('a failure or tap can interrupt playing dead, then current diagnostics win', () => {
  assert.equal(currentPose(2, null), 'dead');
  assert.equal(currentPose(2, 'hiss'), 'hiss');
  assert.equal(currentPose(1, null), 'dead');
  assert.equal(currentPose(0, null), 'idle');
  assert.equal(currentPose(1, 'flee'), 'dead');
  assert.equal(currentPose(0, 'flee'), 'flee');
  assert.equal(currentPose(0, 'dead'), 'dead');
});

test('the possum escapes in either direction and can double back at both edges', () => {
  assert.ok(escapeTarget(.5, true) > .5);
  assert.ok(escapeTarget(.5, false) < .5);
  assert.ok(escapeTarget(.95, true) < .95);
  assert.ok(escapeTarget(.05, false) > .05);
  for (const start of [0, .2, .5, .8, 1]) {
    for (const side of [false, true]) {
      const end = escapeTarget(start, side);
      assert.ok(end >= 0 && end <= 1 && start !== end);
    }
  }
});

test('a Codex usage limit holds every reaction until recovery', () => {
  for (const reaction of [null, 'hiss', 'eat', 'flee', 'dead', 'limit']) {
    assert.equal(currentPose(0, reaction, true), 'dead');
    assert.equal(currentPose(2, reaction, true), 'dead');
  }
  assert.equal(currentPose(0, 'limit'), 'dead');
  assert.equal(currentPose(0, 'eat', false), 'eat');
  assert.equal(currentPose(2, 'eat', false), 'dead');
});

test('a local demo shows its pose while live limits and diagnostics keep their state', () => {
  assert.equal(currentPose(2, 'hiss', true, 'eat'), 'eat');
  assert.equal(currentPose(2, 'hiss', true), 'dead');
  assert.equal(currentPose(3, null, false, 'hiss'), 'hiss');
  assert.equal(currentPose(3, null, false), 'dead');
  assert.equal(currentPose(0, 'eat', false, 'dead'), 'dead');
  assert.equal(currentPose(0, 'eat', false), 'eat');
});

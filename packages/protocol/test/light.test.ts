import { expect, it } from 'vitest';
import { PeerFrameSchema } from '../src/index.js';
import { PEER_FRAME_TYPES } from '../src/light.js';

it('the light list of peer frames is the schema\'s: a new frame is added to both, or the bridge drops it', () => {
  expect([...PEER_FRAME_TYPES].sort()).toEqual(PeerFrameSchema.options.map(o => o.shape.type.value).sort());
});

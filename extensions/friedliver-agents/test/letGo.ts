// For tests of what a step does once it was allowed: the person's approval of exactly it (src/host/authority.ts), as
// bridgeRequests.ts gives it. Without it a step that cannot be taken back is refused where it is done.
import type { Prepared } from '../src/host/system';

export const letGo = (p: Prepared): Prepared => {
  p.authorize?.('person');
  return p;
};

import type { BridgeCall } from '../bridge/protocol';

// Only the host can attach an observation to the exact request. Never infer it from app text.
export interface ReadReceipt {
  observation?: string;
  unchanged?: boolean;
  empty?: boolean;
  planCompleted?: boolean;
  deletions?: import('./mayaDeletion').Deletion[];
  expectedDeletion?: string;
}
export const verifiedReads = new WeakMap<BridgeCall, ReadReceipt>();

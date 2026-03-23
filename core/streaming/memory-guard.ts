import type { MemoryBudgetPolicy } from './types';

export type MemoryGuardAction =
  | 'none'
  | 'reduceConcurrency'
  | 'reduceWindow'
  | 'increaseChunkInterval'
  | 'pauseFetch'
  | 'flushAndDrain'
  | 'abortTask';

export type MemoryGuardDecision = {
  level: 'normal' | 'soft' | 'hard';
  actions: MemoryGuardAction[];
};

export class MemoryGuard {
  constructor(private readonly policy: MemoryBudgetPolicy) {}

  evaluate(currentHeapMB: number): MemoryGuardDecision {
    if (currentHeapMB >= this.policy.hardLimitMB) {
      return {
        level: 'hard',
        actions: [...this.policy.actionsOnHardLimit],
      };
    }

    if (currentHeapMB >= this.policy.softLimitMB) {
      return {
        level: 'soft',
        actions: [...this.policy.actionsOnSoftLimit],
      };
    }

    return {
      level: 'normal',
      actions: ['none'],
    };
  }
}

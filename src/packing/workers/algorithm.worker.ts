// =============================================================================
// Algorithm worker thread
//
// Runs ONE packing algorithm in a worker_threads thread, spawned by
// run-algorithm.ts. Each algorithm runs in parallel via this mechanism (one
// thread per algorithm).
//
// Multi-stop orchestration:
//   The packing processor builds an `expandedItems` list with stopIndex
//   attached to every item, plus passes the routing job's stopSequence.
//   This worker wraps each algorithm with orchestrateMultiStop(), which
//   partitions the truck depth proportionally to each stop's volume share
//   and calls the algorithm once per zone with a virtual sub-truck.
//
//   For single-stop deliveries (stopSequence has 0 or 1 entries), the
//   orchestrator calls the algorithm once with the full truck — identical
//   to the prior single-stop benchmarking behavior.
// =============================================================================

import { parentPort, workerData } from 'worker_threads';
import { h1 } from '../algorithms/h1';
import { greedySearch } from '../algorithms/greedy-search';
import { bottomLeftFill } from '../algorithms/blf';
import { extremePoint } from '../algorithms/extreme-point';
import { graspVnd } from '../algorithms/grasp-vnd';
import {
  orchestrateMultiStop,
  AlgorithmFn,
} from '../orchestrators/multi-stop-orchestrator';

function cloneItems(items: any[]) {
  return items.map((i) => ({ ...i }));
}

const { algorithm, items, truck, stopSequence } = workerData;
let result;
const start = performance.now();

// Each algorithm below is assigned to `algoFn` for the orchestrator. Four of
// the five algorithms have signature (items, truck) and can be passed to the
// orchestrator directly. Greedy has signature (items, truck, options) — we
// wrap it with a closure that fixes multiStart=true for benchmark-parity
// behavior.

let algoFn: AlgorithmFn;
switch (algorithm) {
  case 'h1':
    algoFn = h1;
    break;

  case 'greedy_search':
    // Greedy's signature: (items, truck, options).
    // Closure fixes options.multiStart=true for benchmark-parity behavior.
    algoFn = (items, truck) => greedySearch(items, truck);
    break;

  case 'bottom_left_fill':
    algoFn = bottomLeftFill;
    break;

  case 'extreme_point':
    algoFn = extremePoint;
    break;

  case 'grasp_vnd':
    algoFn = graspVnd;
    break;

  default:
    parentPort?.postMessage({ error: `Unknown algorithm: ${algorithm}` });
    process.exit(1);
}

// orchestrateMultiStop handles both single-stop and multi-stop cases
// transparently:
//   - stopSequence with 0 or 1 entries → single algorithm call with the full
//     truck (identical to prior single-stop behavior).
//   - stopSequence with 2+ entries → truck partitioned into zones by volume
//     share (with longest-item floor); algorithm called once per zone with a
//     virtual sub-truck; results translated back to absolute coordinates.
result = orchestrateMultiStop(
  algoFn,
  cloneItems(items),
  truck,
  stopSequence ?? [],
);

const end = performance.now();

parentPort?.postMessage({
  result,
  execution_time_ms: end - start,
});

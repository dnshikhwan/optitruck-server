// benchmark.ts
// ─────────────────────────────────────────────────────────────────────────────
// OR-Library thpack benchmark runner for OptiTruck.
//
// USAGE (run from your project root):
//   npx ts-node -r tsconfig-paths/register scripts/benchmark.ts thpack1.txt
//
// INSTALL tsconfig-paths if not already:
//   npm install --save-dev tsconfig-paths
//
// WHY tsconfig-paths: your algo files use "src/..." absolute imports.
// tsconfig-paths tells ts-node to resolve them from your tsconfig.json.
// ─────────────────────────────────────────────────────────────────────────────

import * as fs from 'fs';
import * as path from 'path';
import { bottomLeftFill } from 'src/packing/algorithms/blf';
import { extremePoint } from 'src/packing/algorithms/extreme-point';
import { graspVnd } from 'src/packing/algorithms/grasp-vnd';
import { greedySearch } from 'src/packing/algorithms/greedy-search';
import { h1 } from 'src/packing/algorithms/h1';

// ── Import your actual algorithm entry points ─────────────────────────────
// Adjust these paths if your file structure differs.

// ── Import entity types so we can fake them ───────────────────────────────
import {
  FragilityLevel,
  ShipmentItems,
} from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';

// ─────────────────────────────────────────────────────────────────────────────
// FAKE ENTITY BUILDERS
//
// For benchmarking we disable all physical constraints so algorithms run
// as pure 3D geometry — exactly what the thpack benchmark tests.
// We set:
//   allow_horizontal_rotation = true  → all 6 rotations allowed
//   this_side_up               = false → no upright-only restriction
//   is_stackable               = true  → stacking always allowed
//   fragility                  = LOW   → no fragility gate
//   max_stack_weight_kg        = 9999  → effectively no weight limit
//   weight_kg                  = 1     → light items, passes density check
// ─────────────────────────────────────────────────────────────────────────────

let itemIdCounter = 0;

function makeFakeItem(
  width_cm: number,
  height_cm: number,
  length_cm: number,
  instanceIndex: number,
): ShipmentItems {
  const id = `bench_item_${++itemIdCounter}`;
  return {
    // Identity
    id,
    name: `item_${id}`,
    instanceIndex,

    // Dimensions — these are the real values from the thpack file
    width_cm: width_cm as any,
    height_cm: height_cm as any,
    length_cm: length_cm as any,

    // Weight — minimal, passes all density/support checks
    weight_kg: Math.max(
      1,
      Math.round((width_cm * height_cm * length_cm) / 10000),
    ) as any,

    // Physical constraint flags — all permissive for benchmarking
    allow_horizontal_rotation: true,
    this_side_up: false,
    is_stackable: true,
    fragility: FragilityLevel.LOW,
    max_stack_weight_kg: 9999 as any,

    // Remaining required fields — set to safe defaults
    quantity: 1,
    sku: null,
    shipment: null as any,
    shipment_id: null as any,
    created_at: new Date(),
    updated_at: new Date(),
  } as unknown as ShipmentItems;
}

function makeFakeTruck(
  width_cm: number,
  height_cm: number,
  length_cm: number,
): Truck {
  return {
    id: 'bench_truck',
    name: 'Benchmark Truck',
    width_cm: width_cm as any,
    height_cm: height_cm as any,
    length_cm: length_cm as any,
    max_weight_kg: 999999 as any,
    created_at: new Date(),
    updated_at: new Date(),
  } as unknown as Truck;
}

// ─────────────────────────────────────────────────────────────────────────────
// THPACK PARSER
//
// Format (all whitespace-delimited):
//   First token: total problems P
//   Per problem:
//     problem_number  seed
//     length  width  height          ← container dimensions
//     n                              ← number of box types
//     type_id  len  len_flag  wid  wid_flag  hgt  hgt_flag  qty   (×n lines)
//
// The 0/1 orientation flags after each dimension indicate whether vertical
// placement is allowed. We ignore them and let the algorithms decide via
// allow_horizontal_rotation / this_side_up flags set above.
// ─────────────────────────────────────────────────────────────────────────────

interface Problem {
  problemNumber: number;
  truck: Truck;
  items: ShipmentItems[];
}

function parseThpackFile(filePath: string): Problem[] {
  const tokens = fs
    .readFileSync(filePath, 'utf-8')
    .trim()
    .split(/\s+/)
    .map(Number);

  let cursor = 0;
  const next = () => tokens[cursor++];

  const totalProblems = next();
  const problems: Problem[] = [];

  for (let p = 0; p < totalProblems; p++) {
    const problemNumber = next();
    next(); // seed — discard

    // Container dimensions: thpack uses L × W × H
    // We map: length=L (truck depth/z-axis), width=W, height=H
    const binL = next(); // container length  → truck length_cm (z-axis depth)
    const binW = next(); // container width   → truck width_cm
    const binH = next(); // container height  → truck height_cm

    const truck = makeFakeTruck(binW, binH, binL);

    const numBoxTypes = next();
    const items: ShipmentItems[] = [];

    for (let t = 0; t < numBoxTypes; t++) {
      next(); // box type id — discard
      const len = next();
      next(); // length orientation flag — ignored
      const wid = next();
      next(); // width orientation flag — ignored
      const hgt = next();
      next(); // height orientation flag — ignored
      const qty = next();

      // Expand each box type into qty individual items
      for (let q = 0; q < qty; q++) {
        // Map box dimensions to item dimensions:
        // box length → item width_cm
        // box width  → item length_cm (depth)
        // box height → item height_cm
        items.push(makeFakeItem(len, hgt, wid, q));
      }
    }

    problems.push({ problemNumber, truck, items });
  }

  return problems;
}

// ─────────────────────────────────────────────────────────────────────────────
// ALGORITHM REGISTRY
// Add/remove algorithms here. Each entry maps a display name to the function.
// The function signature must match: (items, truck) => PackingResult
// ─────────────────────────────────────────────────────────────────────────────

const ALGORITHMS = [
  { name: 'greedy', fn: greedySearch },
  { name: 'BLF', fn: bottomLeftFill },
  { name: 'Extreme Point', fn: extremePoint },
  { name: 'h1', fn: h1 },
  { name: 'GRASP/VND', fn: graspVnd },
];

// ─────────────────────────────────────────────────────────────────────────────
// RUNNER
// ─────────────────────────────────────────────────────────────────────────────

interface RawRow {
  problem: number;
  totalItems: number;
  algorithm: string;
  placedItems: number;
  unplacedItems: number;
  utilization: number; // usedVolumePercent from your PackingResult
  timeMs: number;
}

function run(inputFile: string) {
  console.log(`\nOptiTruck OR-Library Benchmark`);
  console.log(`Input: ${inputFile}`);
  console.log(`Algorithms: ${ALGORITHMS.map((a) => a.name).join(', ')}\n`);

  const problems = parseThpackFile(inputFile);
  console.log(`Parsed ${problems.length} problems.\n`);

  const rows: RawRow[] = [];

  for (const problem of problems) {
    process.stdout.write(
      `Problem ${String(problem.problemNumber).padStart(3)}/${problems.length}` +
        ` — ${String(problem.items.length).padStart(3)} items  `,
    );

    for (const algo of ALGORITHMS) {
      // Deep-clone items so each algorithm gets a fresh copy.
      // (Some algorithms mutate or sort the input array.)
      const itemsCopy = problem.items.map((i) => ({ ...i }));

      const t0 = Date.now();
      let result;
      try {
        result = algo.fn(itemsCopy as any, problem.truck);
      } catch (err) {
        // If an algorithm throws on a problem, record 0% and continue.
        console.error(
          `\n  ⚠ ${algo.name} threw on problem ${problem.problemNumber}: ${err}`,
        );
        result = {
          placedItems: [],
          unplacedItems: itemsCopy,
          usedVolumePercent: 0,
          wastedVolumePercent: 100,
        };
      }
      const timeMs = Date.now() - t0;

      rows.push({
        problem: problem.problemNumber,
        totalItems: problem.items.length,
        algorithm: algo.name,
        placedItems: result.placedItems.length,
        unplacedItems: result.unplacedItems.length,
        utilization: parseFloat((result.usedVolumePercent ?? 0).toFixed(2)),
        timeMs,
      });

      process.stdout.write(
        `[${algo.name.split(' ')[0]} ${result.usedVolumePercent?.toFixed(1)}%] `,
      );
    }
    console.log();
  }

  writeCSVs(rows);
  printSummaryTable(rows);
}

// ─────────────────────────────────────────────────────────────────────────────
// OUTPUT
// ─────────────────────────────────────────────────────────────────────────────

function writeCSVs(rows: RawRow[]) {
  const inputFile = process.argv[2] || '';
  const dir = path.dirname(inputFile);
  const baseName = path.basename(inputFile, path.extname(inputFile)); // e.g. "thpack1"

  // Raw CSV — one row per (problem × algorithm)
  const rawHeader = [
    'problem_number',
    'total_items',
    'algorithm',
    'placed_items',
    'unplaced_items',
    'volume_utilization_pct',
    'execution_time_ms',
  ].join(',');

  const rawBody = rows
    .map((r) =>
      [
        r.problem,
        r.totalItems,
        `"${r.algorithm}"`,
        r.placedItems,
        r.unplacedItems,
        r.utilization,
        r.timeMs,
      ].join(','),
    )
    .join('\n');

  const rawPath = path.join(dir, `benchmark_${baseName}_raw.csv`);
  fs.writeFileSync(rawPath, rawHeader + '\n' + rawBody);
  console.log(`\nRaw results  → ${rawPath}`);

  // Summary CSV — averages per algorithm
  const summaryHeader = [
    'algorithm',
    'avg_volume_utilization_pct',
    'min_utilization_pct',
    'max_utilization_pct',
    'avg_items_placed_pct',
    'avg_execution_time_ms',
    'problems_tested',
  ].join(',');

  const summaryBody = buildSummary(rows)
    .map((s) =>
      [
        `"${s.name}"`,
        s.avgUtil,
        s.minUtil,
        s.maxUtil,
        s.avgPlacedPct,
        s.avgTime,
        s.count,
      ].join(','),
    )
    .join('\n');

  const summaryPath = path.join(dir, `benchmark_${baseName}_summary.csv`);
  fs.writeFileSync(summaryPath, summaryHeader + '\n' + summaryBody);
  console.log(`Summary      → ${summaryPath}`);
}

interface Summary {
  name: string;
  avgUtil: number;
  minUtil: number;
  maxUtil: number;
  avgPlacedPct: number;
  avgTime: number;
  count: number;
}

function buildSummary(rows: RawRow[]): Summary[] {
  // Group rows by algorithm name
  const groups = new Map<string, RawRow[]>();
  for (const r of rows) {
    if (!groups.has(r.algorithm)) groups.set(r.algorithm, []);
    groups.get(r.algorithm)!.push(r);
  }

  const avg = (arr: number[]) =>
    parseFloat((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2));

  const summaries: Summary[] = [];
  for (const [name, algoRows] of groups) {
    const utils = algoRows.map((r) => r.utilization);
    const placedPcts = algoRows.map(
      (r) => (r.placedItems / r.totalItems) * 100,
    );
    const times = algoRows.map((r) => r.timeMs);

    summaries.push({
      name,
      avgUtil: avg(utils),
      minUtil: parseFloat(Math.min(...utils).toFixed(2)),
      maxUtil: parseFloat(Math.max(...utils).toFixed(2)),
      avgPlacedPct: avg(placedPcts),
      avgTime: avg(times),
      count: algoRows.length,
    });
  }
  return summaries;
}

function printSummaryTable(rows: RawRow[]) {
  const summaries = buildSummary(rows);

  console.log('\n' + '═'.repeat(72));
  console.log('  BENCHMARK SUMMARY — OptiTruck vs OR-Library thpack');
  console.log('═'.repeat(72));
  console.log(
    'Algorithm'.padEnd(16),
    'Avg Util%'.padStart(10),
    'Min%'.padStart(7),
    'Max%'.padStart(7),
    'Placed%'.padStart(9),
    'Avg ms'.padStart(8),
  );
  console.log('─'.repeat(72));

  for (const s of summaries) {
    console.log(
      s.name.padEnd(16),
      String(s.avgUtil).padStart(10),
      String(s.minUtil).padStart(7),
      String(s.maxUtil).padStart(7),
      String(s.avgPlacedPct).padStart(9),
      String(s.avgTime).padStart(8),
    );
  }
  console.log('═'.repeat(72));
  console.log();
}

// ─────────────────────────────────────────────────────────────────────────────
// ENTRY POINT
// ─────────────────────────────────────────────────────────────────────────────

const inputFile = process.argv[2];
if (!inputFile) {
  console.error(
    'Usage: npx ts-node -r tsconfig-paths/register scripts/benchmark.ts <thpack_file>',
  );
  process.exit(1);
}

run(path.resolve(inputFile));

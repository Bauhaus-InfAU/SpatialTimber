"""First test of the layout engine's low-level route (load_model, sample) on this machine.

Run with local\\envs\\ag050\\python.exe. Engine code is imported unchanged; nothing is
written outside the output folder given on the command line. The engine's own state
folder (%LOCALAPPDATA%\\SpatialTimber\\ApartmentGenerators) is not touched.

1. Builds the inputs of every apartment of one apartment-mix-layouts v1 export with the
   engine's own Catalog (native adapter, Builder) into <out>/catalog.
2. Loads the model once, then samples: first the seed of the web app's run of 2026-12-10
   on f0-161 (to compare with its stored labels), then more seeds and other apartments.
3. Evaluates every result with the engine's own Strict Validity v1.2 (evaluate_candidate).
"""
import argparse, hashlib, json, pathlib, random, subprocess, sys, time
import numpy as np


def smi():
    out = subprocess.check_output(['nvidia-smi', '--query-gpu=memory.used', '--format=csv,noheader,nounits'], text=True)
    return int(out.strip().splitlines()[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--export', required=True)
    ap.add_argument('--resources', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--reference', help='candidate folder of the earlier web app run (read only)')
    ap.add_argument('--per-apartment', type=int, default=4)
    ap.add_argument('--first-apartment', default='f0-161')
    ap.add_argument('--first-seeds', type=int, default=8)
    ap.add_argument('--sweep', type=int, default=0, help='instead: this many seeds for every READY apartment')
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    log = []

    from spatialtimber_apartments.webapp.catalog import Catalog, origin
    from spatialtimber_apartments.webapp import storage
    from spatialtimber_apartments.inputs.prepared import PreparedCondition
    from spatialtimber_apartments.evaluation.api import evaluate_candidate

    t = time.perf_counter()
    cat = Catalog(a.export, out / 'catalog')
    ready = [x for x in cat.apartments.values() if x['status'] == 'READY']
    blocked = [(x['apartment_id'], x['blockers']) for x in cat.apartments.values() if x['status'] != 'READY']
    print(f'catalog: {len(cat.apartments)} apartments, {len(ready)} READY, blocked {blocked}, {time.perf_counter()-t:.1f}s', flush=True)

    def prepared(apt):
        payload = storage.read(cat.source_file(apt['input_file']))
        with np.load(cat.source_file(apt['tensor_file']), allow_pickle=False) as z:
            rgb, mask = z['rgb64'].copy(), z['mask64'].copy()
        ident = json.dumps(origin(apt), sort_keys=True)
        cond = PreparedCondition.from_arrays(rgb, mask, apt['required_bedrooms'], ident,
                                             expected_condition_id=apt['condition_id'])
        ents = [e['segment_local_m'] for e in payload['entrances']]
        return cond, mask, ents

    # the plan: (apartment, seed)
    by_id = {x['apartment_id']: x for x in ready}
    jobs = []
    rng = random.Random(20261212)
    if a.sweep:
        for x in sorted(ready, key=lambda x: x['apartment_id']):
            for _ in range(a.sweep): jobs.append((x, rng.randrange(2**63), 'sweep'))
    first = by_id[a.first_apartment]
    ref_seed = None
    if a.reference and not a.sweep:
        ref = json.loads((pathlib.Path(a.reference) / 'candidate.json').read_text())
        ref_seed = int(ref['seed']); jobs.append((first, ref_seed, 'reference'))
    for _ in range(0 if a.sweep else a.first_seeds):
        jobs.append((first, rng.randrange(2**63), 'more seeds'))
    # one apartment of every other programme type
    seen = {first['programme_type']} if not a.sweep else {'1r','2r','3r','4r','5r'}
    for x in sorted(ready, key=lambda x: x['apartment_id']):
        if x['programme_type'] not in seen:
            seen.add(x['programme_type'])
            for _ in range(a.per_apartment):
                jobs.append((x, rng.randrange(2**63), 'other type'))

    before = smi(); print(f'GPU before load: {before} MiB', flush=True)
    import torch
    from spatialtimber_apartments import load_model
    from spatialtimber_apartments.inference.sampling import sample
    t = time.perf_counter()
    runtime, evidence = load_model(a.resources)
    load_s = time.perf_counter() - t
    after = smi(); print(f'model loaded in {load_s:.1f}s; GPU {after} MiB (+{after-before})', flush=True)

    rows = []
    for apt, seed, why in jobs:
        cond, mask, ents = prepared(apt)
        t = time.perf_counter()
        r = sample(runtime, cond, int(seed))
        torch.cuda.synchronize(); s = time.perf_counter() - t
        y = np.asarray(r['labels64'])
        t = time.perf_counter()
        ev = evaluate_candidate(y, mask, ents, apt['required_bedrooms'])
        e_s = time.perf_counter() - t
        c = ev['classification']
        name = f"{apt['apartment_id']}_{seed}"
        np.save(out / f'{name}_labels64.npy', y)
        np.save(out / f'{name}_mask64.npy', mask)
        row = {'apartment': apt['apartment_id'], 'type': apt['programme_type'], 'count': apt['required_bedrooms'],
               'seed': str(seed), 'why': why, 'sample_s': round(s, 2), 'evaluate_s': round(e_s, 2),
               'classification': c['classification'], 'actual_count': c['actual_count'],
               'flags': c['strict_flags'], 'failures': c['failure_codes'],
               'labels_sha256': hashlib.sha256(np.ascontiguousarray(y).tobytes()).hexdigest(),
               'condition_id': cond.condition_id}
        if why == 'reference':
            old = np.load(pathlib.Path(a.reference) / 'labels64.npy', allow_pickle=False)
            row['equal_to_web_app_run'] = bool(np.array_equal(old, y))
        rows.append(row)
        print(json.dumps({k: row[k] for k in ['apartment', 'type', 'seed', 'sample_s', 'classification', 'actual_count', 'failures']} | ({'equal_to_web_app_run': row['equal_to_web_app_run']} if 'equal_to_web_app_run' in row else {})), flush=True)

    peak = smi()
    summary = {'load_s': round(load_s, 1), 'gpu_before_MiB': before, 'gpu_after_load_MiB': after, 'gpu_end_MiB': peak,
               'torch_max_allocated_GiB': round(torch.cuda.max_memory_allocated() / 2**30, 2),
               'torch_reserved_GiB': round(torch.cuda.memory_reserved() / 2**30, 2),
               'checkpoint': runtime['_manifest'].get('source_checkpoint_provenance_only'),
               'rows': rows}
    (out / 'summary.json').write_text(json.dumps(summary, indent=1))
    counts = {}
    for r in rows: counts[r['classification']] = counts.get(r['classification'], 0) + 1
    print('verdicts:', counts, '| mean sample s:', round(sum(r['sample_s'] for r in rows) / len(rows), 2))
    del runtime; torch.cuda.empty_cache()


if __name__ == '__main__':
    main()

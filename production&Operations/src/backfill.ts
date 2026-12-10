import { makePool, now, sleep } from './db';

const BATCH = Number(process.env.BATCH ?? 2000);
const pool = makePool(5450, { max: 1 });            // one query at a time → one connection

async function main(): Promise<void> {
    // 1. the range to cover
    const { rows } = await pool.query('SELECT min(id) AS lo, max(id) AS hi FROM users');
    const lo = Number(rows[0].lo);                    // bigint comes back as a string
    const hi = Number(rows[0].hi);
    console.log(`${now()} backfill ids ${lo}..${hi}, batch ${BATCH}`);

    // 2. one short transaction per batch
    let total = 0;
    for (let start = lo; start <= hi; start += BATCH) {
        const end = start + BATCH;                      // exclusive: this batch is [start, end)
        const t = Date.now();
        const res = await pool.query(
            'UPDATE users SET full_name = name WHERE id >= $1 AND id < $2 AND full_name IS NULL',
            [start, end],
        );
        total += res.rowCount ?? 0;
        console.log(`${now()} ids ${start}-${end - 1}: ${res.rowCount} rows in ${Date.now() - t} ms`);
        await sleep(50);                                // let the app and vacuum breathe
    }

    // 3. prove it
    const missing = await pool.query('SELECT count(*)::int AS n FROM users WHERE full_name IS NULL');
    const wrong = await pool.query('SELECT count(*)::int AS n FROM users WHERE full_name IS DISTINCT FROM name');
    console.log(`${now()} done: ${total} rows updated | still missing: ${missing.rows[0].n} | different from name: ${wrong.rows[0].n}`);
    await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
import { Pool } from 'pg';
import { makePool, now, sleep } from './db';

const PODS = Number(process.env.PODS ?? 8);
const POOL = Number(process.env.POOL ?? 5);
const PORT = Number(process.env.PORT ?? 5450);
let ok = 0;
const errors = new Map<string, number>();

async function worker(pool: Pool): Promise<void> {
    while (true) {
        try { await pool.query('SELECT pg_sleep(0.05)'); ok++; }
        catch (e) {
            const m = (e as Error).message;
            errors.set(m, (errors.get(m) ?? 0) + 1);
            await sleep(100);
        }
    }
}

for (let p = 0; p < PODS; p++) {
    const pool = makePool(PORT, { max: POOL, connectionTimeoutMillis: 2000 });
    for (let c = 0; c < POOL; c++) void worker(pool);
}

setInterval(() => {
    const errs = [...errors].map(([m, c]) => `${m} x${c}`).join('; ') || 'none';
    console.log(`${now()} pods=${PODS} pool=${POOL} port=${PORT} | ok=${ok} | errors: ${errs}`);
    ok = 0; errors.clear();
}, 1000);
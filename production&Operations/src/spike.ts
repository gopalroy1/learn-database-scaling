import { Pool } from 'pg';
import { makePool, now, p99, sleep } from './db';

const SAFE = process.env.SAFE === '1';
// write yourself (step 2): when SAFE, create these two differently.
const shared = makePool(5450, { max: 10 });
const heavyPool: Pool = shared;

const fastMs: number[] = [];
let fastFail = 0, heavyOk = 0, heavyFail = 0;

async function heavyEndpoint(): Promise<void> {      // the flash-sale report
    while (true) {
        try { await heavyPool.query('SELECT pg_sleep(random() * 3)'); heavyOk++; }
        catch { heavyFail++; await sleep(50); }
    }
}

async function fastEndpoint(): Promise<void> {       // e.g. /profile
    while (true) {
        const t = Date.now();
        try { await shared.query('SELECT 1'); fastMs.push(Date.now() - t); }
        catch { fastFail++; }
        await sleep(100);
    }
}

for (let i = 0; i < 30; i++) void heavyEndpoint();
void fastEndpoint();
setInterval(() => {
    console.log(`${now()} SAFE=${SAFE} | fast: p99=${p99(fastMs)} ms fails=${fastFail} | heavy: ok=${heavyOk} fails=${heavyFail}`);
    fastMs.length = 0; fastFail = 0; heavyOk = 0; heavyFail = 0;
}, 1000);
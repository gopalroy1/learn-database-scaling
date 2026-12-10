import { QueryResult } from 'pg';
import { makePool, now, sleep } from './db';

const VERSION = process.env.VERSION ?? 'v1';
const pool = makePool(5450, { max: 3 });

// One entry per app version. v1 is today's app.
// In A4 you add your own versions here, following your plan from A3.
const sql: Record<string, { write: string; read: string }> = {
    v1: {
        write: 'INSERT INTO users (name) VALUES ($1) RETURNING id',
        read: 'SELECT name AS n FROM users WHERE id = $1'
    },
    v2: {
        write: 'INSERT INTO users (name,full_name) VALUES ($1,$1) RETURNING id',
        read: 'SELECT name AS n FROM users WHERE id = $1'
    },
    v3: {
        write: 'INSERT INTO users (name,full_name) VALUES ($1,$1) RETURNING id',
        read: 'SELECT full_name AS n FROM users WHERE id = $1'
    },
    v4: {
        write: 'INSERT INTO users (full_name) VALUES ($1) RETURNING id',
        read: 'SELECT full_name AS n FROM users WHERE id = $1'
    }
};

const show = (r: QueryResult) => (r.rows.length === 0 ? 'no row' : r.rows[0].n ?? 'NULL');

async function main(): Promise<void> {
    const q = sql[VERSION];
    if (!q) throw new Error(`unknown VERSION ${VERSION}`);
    while (true) {
        const start = Date.now();
        try {
            const { rows } = await pool.query(q.write, [`user-${VERSION}-${Date.now()}`]);
            const newId = Number(rows[0].id);
            const oldId = 1 + Math.floor(Math.random() * 200000); // a seed row: needs the backfill
            const old = await pool.query(q.read, [oldId]);
            const prev = await pool.query(q.read, [newId - 1]);    // a row written a moment ago, maybe by the other version
            console.log(`${now()} ${VERSION} ok id=${newId} | seed ${oldId} -> ${show(old)} | ${newId - 1} -> ${show(prev)} | ${Date.now() - start} ms`);
        } catch (e) {
            console.log(`${now()} ${VERSION} FAILED (${(e as Error).message}) after ${Date.now() - start} ms`);
        }
        await sleep(300);
    }
}
main();
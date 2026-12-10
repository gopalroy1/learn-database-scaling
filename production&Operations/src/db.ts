import { Pool, PoolConfig } from 'pg';

export const makePool = (port: number, extra: PoolConfig = {}): Pool => {
    const pool = new Pool({
        host: 'localhost', port, user: 'postgres', password: 'pass',
        database: 'postgres', ...extra
    });
    pool.on('error', () => { }); // a dropped idle connection must not crash the script
    return pool;
};
export const now = (): string => new Date().toISOString().slice(11, 23);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const p99 = (xs: number[]): number =>
    xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.99)] : 0;
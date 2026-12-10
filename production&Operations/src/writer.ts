import { Client } from 'pg';
import { connectToPrimary } from './db';

let current: { client: Client; name: string } | null = null;
let lastAckId = 0;
const now = () => new Date().toISOString().slice(11, 23);

async function tick(): Promise<void> {
    try {
        if (!current) {
            current = await connectToPrimary();
            current.client.on('error', () => { current = null; });
            console.log(`${now()} connected to ${current.name}`);
        }
        const { rows } = await current.client.query(
            'INSERT INTO orders (note) VALUES ($1) RETURNING id', [`from ${current.name}`]);
        lastAckId = Number(rows[0].id);
        console.log(`${now()} ok id=${lastAckId} on ${current.name}`);
    } catch (e) {
        console.log(`${now()} FAILED (${(e as Error).message}) last acked id=${lastAckId}`);
        current?.client.end().catch(() => { });
        current = null;
    }
}

async function main(): Promise<void> {
    while (true) {
        await tick();
        await new Promise((r) => setTimeout(r, 300));
    }
}
main();
import { Client } from 'pg';

const hosts = [
    { name: 'primary', port: 5440 },
    { name: 'replica1', port: 5441 },
    { name: 'replica2', port: 5442 },
];

export async function connectToPrimary(): Promise<{ client: Client; name: string }> {
    for (const host of hosts) {
        const client = new Client({
            host: 'localhost', port: host.port, user: 'postgres', password: 'pass',
            database: 'postgres', connectionTimeoutMillis: 1000,   // a dead or paused server can't hang us
        });
        try {
            await client.connect();
            const { rows } = await client.query('SELECT pg_is_in_recovery() AS rec');
            if (rows[0].rec === false) return { client, name: host.name };  // accepts writes
            await client.end();                    // a replica: close it, try the next one
        } catch {
            await client.end().catch(() => { });    // dead / paused / refused: close it, try the next one
        }
    }
    throw new Error('no primary found');
}
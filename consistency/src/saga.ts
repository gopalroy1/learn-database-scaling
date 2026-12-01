import { main } from '.';
import { closeAll, poolFor, shards } from './db';

const orch = shards[0];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getStatus(id: string): Promise<string> {
    const { rows } = await orch.query('SELECT status FROM sagas WHERE id = $1', [id]);
    return rows[0].status;
}

async function setStatus(id: string, status: string): Promise<void> {
    await orch.query('UPDATE sagas SET status = $1 WHERE id = $2', [status, id]);
    console.log(`saga ${id} → ${status}`);
}

// ONE local step on ONE shard: receipt + balance change in ONE transaction.
// Receipt already there → the step ran before → skip the balance change.
async function applyStep(
    sagaId: string, step: string, account: string, delta: number, mustNotBeFrozen = false,
): Promise<void> {
    const client = await poolFor(account).connect();
    try {
        await client.query('BEGIN');
        const receipt = await client.query(
            'INSERT INTO applied_steps (saga_id, step) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [sagaId, step]);

        if (receipt.rowCount === 1) {
            const sql = mustNotBeFrozen
                ? 'UPDATE accounts SET balance = balance + $1 WHERE id = $2 AND NOT frozen'
                : 'UPDATE accounts SET balance = balance + $1 WHERE id = $2';
            const res = await client.query(sql, [delta, account]);
            if (res.rowCount === 0) throw new Error(`${step} failed for ${account}`);
        } else {
            console.log(`${step} already done for saga ${sagaId} → skipping`);
        }

        await client.query('COMMIT');          // receipt + balance commit together
    } catch (e) {
        await client.query('ROLLBACK');        // receipt + balance both undone
        throw e;
    } finally {
        client.release();
    }
}

async function saga(id: string, from: string, to: string, amount: number): Promise<void> {
    console.log('--- before ---');
    await main();

    await orch.query(
        "INSERT INTO sagas (id, from_account, to_account, amount, status) VALUES ($1, $2, $3, $4, 'STARTED') ON CONFLICT (id) DO NOTHING",
        [id, from, to, amount]);
    let status = await getStatus(id);
    console.log(`saga ${id} starts from ${status}`);

    // Step 1: debit. If it fails, it throws → saga stops (nothing happened, nothing to undo)
    if (status === 'STARTED') {
        await applyStep(id, 'debit', from, -amount);
        await setStatus(id, 'DEBITED');
        status = 'DEBITED';
        if (process.env.CRASH_AFTER_DEBIT === '1') { console.log('crash!'); process.exit(1); }
        console.log('half-done → run `npm run total` now (5 s)');
        await sleep(5000);
    }

    // Step 2: credit. If it fails → mark for compensation (don't throw)
    if (status === 'DEBITED') {
        try {
            await applyStep(id, 'credit', to, amount, true);
            await setStatus(id, 'COMPLETED');
            status = 'COMPLETED';
        } catch (e) {
            console.log(`credit failed (${(e as Error).message}) → compensating`);
            await setStatus(id, 'COMPENSATING');
            status = 'COMPENSATING';
        }
    }

    // Compensation: refund the debit (a NEW transaction, not a rollback)
    if (status === 'COMPENSATING') {
        await applyStep(id, 'refund', from, amount);
        await setStatus(id, 'COMPENSATED');
        status = 'COMPENSATED';
    }

    console.log(`--- after (saga ${id}: ${status}) ---`);
    await main();
}

const [id, from, to, amt] = process.argv.slice(2);
saga(id, from, to, Number(amt))
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(closeAll);
import { Pool } from 'pg';
import { main } from '.';
import { closeAll, poolFor, shards } from './db';

const orch = shards[0];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Saga = { id: string; from_account: string; to_account: string; amount: number; status: string };

async function loadOrCreate(id: string, from: string, to: string, amount: number): Promise<Saga> {
    await orch.query(
        "INSERT INTO sagas (id, from_account, to_account, amount, status) VALUES ($1, $2, $3, $4, 'STARTED') ON CONFLICT (id) DO NOTHING",
        [id, from, to, amount]);
    const { rows } = await orch.query('SELECT * FROM sagas WHERE id = $1', [id]);
    return rows[0];
}

async function saveStatus(id: string, status: string): Promise<string> {
    await orch.query('UPDATE sagas SET status = $2 WHERE id = $1', [id, status]);
    console.log(`saga ${id} → ${status}`);
    return status;
}
// One local transaction on one shard: BEGIN;
//   INSERT INTO applied_steps (saga_id, step) ... ON CONFLICT DO NOTHING
//   if it inserted nothing → the step already ran → COMMIT and return
//   for 'credit': if the account is frozen → throw (the step fails)
//   UPDATE the balance by delta; COMMIT. On error: ROLLBACK and rethrow.
async function applyStep(pool: Pool, sagaId: string, step: string, account: string, delta: number): Promise<void> {
    // write yourself
}

// STARTED  → debit from  → DEBITED
// (if CRASH_AFTER_DEBIT=1: process.exit(1) here)
// await sleep(5000)        — so you can run `npm run total` while the saga is half-done
// DEBITED  → credit to    → COMPLETED
//          → credit fails → refund from → COMPENSATED
// Start from whatever status the saga already has, so a rerun resumes.
async function runTransfer(saga: Saga): Promise<void> {
    // write yourself
}
async function saga(id: string, from_account: string, to_account: string, amount: number) {
    console.log('Saga started the total before the transaction is -->')
    await main()//Total before transaction
    await orch.query(`INSERT INTO sagas (id,from_account,to_account,amount,status) values ($1,$2,$3,$4,'STARTED') ON CONFLICT DO NOTHING`, [id, from, to, amount])
    const initialSagaRow = await orch.query("SELECT * FROM sagas WHERE ID=$1", [id])
    console.log('Saga is added it is ', initialSagaRow.rows)
    const CRASH_AFTER_SAGA_ENTRY = false;
    const CRASH_AFTER_DEBIT = false;
    const CRASH_AFTER_CREDIT = false;
    let CREDIT_FAILED = false;
    //
    if (CRASH_AFTER_SAGA_ENTRY) {
        process.exit(1)
    }
    //Now start debit
    if (initialSagaRow?.rows[0]?.status == 'STARTED') {
        const fromClient = await poolFor(from).connect();

        await fromClient.query('BEGIN')
        console.log("Shard own transaction started for debit")
        try {
            const receipt = await fromClient.query('INSERT INTO applied_steps(saga_id,step) values ($1,$2) ON CONFLICT DO NOTHING', [id, 'STARTED'])
            if (receipt?.rowCount === 1) {
                await fromClient.query('UPDATE accounts set balance = balance - $1 where id= $2', [amount, from])
                console.log("Balance debit inside the transaction")
                console.log("Receipt for debit is added")
                await fromClient.query('COMMIT')
                await orch.query('UPDATE sagas status=$1 WHERE id=$2', ['DEBITED', id])
            }
            if (CRASH_AFTER_DEBIT) {
                process.exit(1)
            }
            console.log("Orch updated after the debit")
        } catch (error) {
            console.log("Debit was failed", error)
            await fromClient.query('ROLLBACK')
            await fromClient.end()
            // throw error
        }
        finally {
            fromClient.release()
        }
    }
    //Now start credit
    const sagaAfterDebit = await orch.query("SELECT * FROM SHARDS WHERE ID=$1", [id])
    if (sagaAfterDebit?.rows[0]?.status === 'DEBITED') {

        const toClient = await poolFor(to).connect();
        await toClient.query('BEGIN')
        console.log("Shard own transaction started for credit")
        try {
            const receiptCredit = await toClient.query('INSERT INTO applied_steps(saga_id,step) values ($1,$2) ON CONFLICT DO NOTHING', [id, 'STARTED'])
            if (receiptCredit?.rowCount === 1) {
                const credit = await toClient.query('UPDATE accounts set balance = balance + $1 where id= $2 AND NOT frozen', [amount, to])
                if (credit.rowCount === 0) throw new Error('account frozen');
                console.log("Balance credit inside the transaction")
                if (CRASH_AFTER_CREDIT) {
                    throw new Error("Crashed after credit")
                }
                console.log("Orch updated after the after")
                await toClient.query('COMMIT')
                await orch.query('UPDATE sagas status=$1 WHERE id=$2', ['CREDITED', id])
            }
        } catch (error) {
            CREDIT_FAILED = true;
            console.log("Credit was failed", error)
            await toClient.query('ROLLBACK')
            await orch.query('UPDATE sagas status=$1 WHERE id=$2', ['COMPENSATE', id])
            //Revert May be I should not commit the debit until credit happens?
            await toClient.end()
            // throw error
        }
        finally {
            toClient.release()
        }
    }
    const sagaAfterCredit = await orch.query("SELECT * FROM SHARDS WHERE ID=$1", [id])

    if (CREDIT_FAILED || sagaAfterCredit?.rows[0]?.status === 'COMPENSATE') {
        const fromClientCompensate = await poolFor(from).connect();
        try {
            await fromClientCompensate.query('BEGIN')
            const receiptCredit = await fromClientCompensate.query('INSERT INTO applied_steps(saga_id,step) values ($1,$2) ON CONFLICT DO NOTHING', [id, 'REFUND'])
            if (receiptCredit?.rowCount === 1) {
                await fromClientCompensate.query('UPDATE accounts set balance = balance + $1 where id= $2', [amount, from])
                await fromClientCompensate.query('COMMIT')
                await orch.query('UPDATE sagas status=$1 WHERE id=$2', ['COMPLETED_WITH_COMPENSATION', id])
            }
        } catch (error) {
            console.error("Error while compensating", error)
            await fromClientCompensate.query('ROLLBACK')
            await fromClientCompensate.end()
            // throw error
        }
        finally {
            fromClientCompensate.release()
        }

    }
    console.log('SUCESS transaction done total is')
    await main()//to get the new total


}
const [id, from, to, amt] = process.argv.slice(2);
loadOrCreate(id, from, to, Number(amt))
    .then(runTransfer)
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(closeAll);
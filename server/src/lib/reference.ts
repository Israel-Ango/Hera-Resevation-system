import { randomInt } from 'node:crypto';
import { query, type Queryable } from '../db.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateReference(today: string, client?: Queryable): Promise<string> {
  const datePart = today.slice(2).replace(/-/g, ''); // YYMMDD
  for (let attempt = 0; attempt < 10; attempt++) {
    let rand = '';
    for (let i = 0; i < 4; i++) rand += ALPHABET[randomInt(ALPHABET.length)];
    const ref = `HH-${datePart}-${rand}`;
    const { rowCount } = await query('select 1 from reservations where reference = $1', [ref], client);
    if (!rowCount) return ref;
  }
  throw new Error('Could not generate a unique reservation reference.');
}

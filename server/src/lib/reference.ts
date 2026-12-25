import { randomInt } from 'node:crypto';
import { Reservation } from '../models/Reservation.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateReference(today: string): Promise<string> {
  const datePart = today.slice(2).replace(/-/g, ''); // YYMMDD
  for (let attempt = 0; attempt < 10; attempt++) {
    let rand = '';
    for (let i = 0; i < 4; i++) rand += ALPHABET[randomInt(ALPHABET.length)];
    const ref = `HH-${datePart}-${rand}`;
    if (!(await Reservation.exists({ reference: ref }))) return ref;
  }
  throw new Error('Could not generate a unique reservation reference.');
}

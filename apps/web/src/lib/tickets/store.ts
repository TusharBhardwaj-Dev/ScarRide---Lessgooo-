import { database } from '../idb';
import type { Ticket } from '../trip/api';

/** Demo tickets bought on this phone. They stay here; the server forgets them after a few hours. */
const run = database('sr-tickets', ['tickets']);

export interface KeptTicket extends Ticket {
  boughtAt: number;
}
export const listTickets = async () =>
  ((await run('tickets', 'readonly', (s) => s.getAll())) as KeptTicket[]).sort(
    (a, b) => b.boughtAt - a.boughtAt,
  );
export const putTicket = (t: KeptTicket) => run('tickets', 'readwrite', (s) => s.put(t));
export const deleteTicket = (id: string) => run('tickets', 'readwrite', (s) => s.delete(id));

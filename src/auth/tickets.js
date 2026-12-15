// Short-lived, HMAC-signed tickets that let a logged-in user open a WebSocket connection.
import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Signs the user data
 * @param {Object} user 
 * @returns The ticket: data.signature
 */
export function signTicket(user) {
    const userData = { userId: user._id.toString(), username: user.username, exp: Date.now() + 30000 };
    const data = Buffer.from(JSON.stringify(userData)).toString('base64url');
    const sign = createHmac('sha256', process.env.TICKET_SECRET).update(data).digest('base64url');
    return data + '.' + sign;
}

/**
 * Verifies if a ticket is valid. Throws errors when the format is invalid or the ticket has expired
 * @param {string} ticket 
 * @returns {{ userId: string, username: string, exp: number }}
 */
export function verifyTicket(ticket) {
    if (typeof ticket !== 'string') throw new Error('Invalid format of this ticket.');
    const ticketParts = ticket.split('.');
    if (ticketParts.length !== 2) throw new Error('Invalid format of this ticket.');
    const data = ticketParts[0];
    const oldSign = ticketParts[1];
    const newSign = createHmac('sha256', process.env.TICKET_SECRET).update(data).digest('base64url');
    if (Buffer.from(oldSign).length !== Buffer.from(newSign).length) throw new Error('Invalid Ticket.');
    if (!timingSafeEqual(Buffer.from(oldSign), Buffer.from(newSign))) throw new Error('Invalid Signature.');

    const newData = JSON.parse(Buffer.from(data, 'base64url').toString());
    if (Date.now() > newData.exp) throw new Error('This ticket already expired.');

    return newData;
}
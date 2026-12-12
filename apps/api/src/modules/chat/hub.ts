import type { Response } from 'express';

/** One open event stream (docs/architecture.md, section 8). */
type Client = {
  res: Response;
  /** Throws when the person may no longer read the room. */
  recheck: () => Promise<void>;
};

/**
 * Open chat streams, by room, in this process. Two API processes would pass
 * messages through PostgreSQL LISTEN/NOTIFY instead (section 11).
 */
export class ChatHub {
  private readonly rooms = new Map<string, Set<Client>>();
  private readonly timers: NodeJS.Timeout[] = [];

  constructor({
    recheckMs = 60_000,
    heartbeatMs = 25_000,
  }: { recheckMs?: number; heartbeatMs?: number } = {}) {
    // A ban, mute or contest start takes effect on open streams within a minute.
    this.timers.push(setInterval(() => void this.recheckAll(), recheckMs).unref());
    // Proxies close quiet connections; a comment line keeps them open.
    this.timers.push(
      setInterval(() => {
        for (const set of this.rooms.values()) for (const c of set) c.res.write(': ping\n\n');
      }, heartbeatMs).unref(),
    );
  }

  /** Starts the stream and keeps it until the browser goes away. */
  open(room: string, res: Response, recheck: () => Promise<void>) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Caddy and nginx: don't buffer this response.
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const client: Client = { res, recheck };
    let set = this.rooms.get(room);
    if (!set) this.rooms.set(room, (set = new Set()));
    set.add(client);
    res.on('close', () => {
      set.delete(client);
      if (set.size === 0) this.rooms.delete(room);
    });
    return client;
  }

  send(res: Response, event: string, data: unknown, id?: string) {
    res.write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /** To everyone reading the room. */
  publish(room: string, event: 'message' | 'deleted', data: { id: string }) {
    for (const c of this.rooms.get(room) ?? [])
      this.send(c.res, event, data, event === 'message' ? data.id : undefined);
  }

  /** Ends streams whose reader lost access, with a `closed` event saying why. */
  async recheckAll() {
    for (const set of this.rooms.values())
      for (const c of [...set])
        await c.recheck().catch((error: unknown) => {
          this.send(c.res, 'closed', {
            reason: error instanceof Error ? error.message : 'You can no longer read this room.',
          });
          c.res.end();
          set.delete(c);
        });
  }

  /** How many streams are open in a room. */
  listeners(room: string) {
    return this.rooms.get(room)?.size ?? 0;
  }

  close() {
    for (const t of this.timers) clearInterval(t);
    for (const set of this.rooms.values()) for (const c of set) c.res.end();
    this.rooms.clear();
  }
}

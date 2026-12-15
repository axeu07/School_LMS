import {
  Injectable,
  type MessageEvent,
  type OnModuleDestroy,
} from "@nestjs/common";
import {
  filter,
  finalize,
  interval,
  map,
  merge,
  Observable,
  of,
  Subject,
  takeUntil,
  timer,
} from "rxjs";

/** One line of a vendor conversation, as both sides see it. */
export type ChatMessage = {
  id: string;
  seq: number;
  vendor: string;
  fromVendor: boolean;
  sender: string;
  body: string;
  order: { id: string; number: string; title: string } | null;
  createdAt: string;
  readAt: string;
};

export type LiveEvent =
  | { type: "message"; message: ChatMessage }
  /** One side opened the conversation: the other side's ticks turn. */
  | { type: "read"; byVendor: boolean; at: string }
  | { type: "order"; order: string }
  /** The vendor's own details changed. */
  | { type: "vendor" };

type Envelope = { schoolId: string; vendor: string; event: LiveEvent };
type Listener = { schoolId: string; userId: string; vendor: string | null };

const heartbeat = 25_000;
/**
 * A stream ends after this long and the browser opens a new one, which checks
 * the sign-in again: a signed-out or switched-off account stops hearing soon.
 */
const streamLife = 5 * 60_000;
const streamsPerUser = 6;

/**
 * Live updates for the vendor pages (server-sent events). Events are handed
 * to the streams open in this API process; with several API processes they
 * would need a shared channel (e.g. Postgres LISTEN/NOTIFY) behind `send`.
 */
@Injectable()
export class VendorLive implements OnModuleDestroy {
  private readonly bus = new Subject<Envelope>();
  private readonly stopped = new Subject<void>();
  private readonly open = new Map<string, Set<Subject<void>>>();
  private readonly closing = new Subject<{ schoolId: string; vendor: string }>();

  send(schoolId: string, vendor: string, event: LiveEvent) {
    this.bus.next({ schoolId, vendor, event });
  }

  /** Ends a vendor's own streams, e.g. when the school switches them off. */
  close(schoolId: string, vendor: string) {
    this.closing.next({ schoolId, vendor });
  }

  /** `vendor` null: the school office, which hears every conversation. */
  listen({ schoolId, userId, vendor }: Listener): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const end = new Subject<void>();
      const mine = this.open.get(userId) ?? new Set<Subject<void>>();
      this.open.set(userId, mine);
      // The oldest stream makes way, so forgotten tabs can't pile up.
      if (mine.size >= streamsPerUser) [...mine][0].next();
      mine.add(end);
      return merge(
        of({ type: "ready", data: "{}" }),
        interval(heartbeat).pipe(map(() => ({ type: "ping", data: "{}" }))),
        this.bus.pipe(
          filter(
            (item) =>
              item.schoolId === schoolId &&
              (vendor === null || item.vendor === vendor),
          ),
          map((item) => ({
            type: "update",
            data: JSON.stringify({ ...item.event, vendor: item.vendor }),
          })),
        ),
      )
        .pipe(
          takeUntil(
            merge(
              end,
              this.stopped,
              timer(streamLife),
              this.closing.pipe(
                filter(
                  (item) =>
                    item.schoolId === schoolId && item.vendor === vendor,
                ),
              ),
            ),
          ),
          finalize(() => {
            mine.delete(end);
            if (!mine.size && this.open.get(userId) === mine)
              this.open.delete(userId);
          }),
        )
        .subscribe(subscriber);
    });
  }

  /** Open streams would keep the server from closing. */
  onModuleDestroy() {
    this.stopped.next();
  }
}

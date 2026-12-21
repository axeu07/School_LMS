"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ArrowLeft, Package, Search, Send } from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { roleHref } from "@/features/demo/navigation";
import { Avatar, Empty } from "@/features/preschool/ui";
import {
  onVendorEvent,
  useVendorConnected,
  vendorsServer,
  type ChatMessage,
  type Vendor,
  type VendorsView,
} from "@/services/server-vendors";
import { Gate, loading, SampleNote, useAct, useVendors } from "./vendor-kit";
import { sampleMessages } from "./vendors-demo";

/* The school office and a vendor, chatting live. The School Admin sees the
   list of vendors beside the chat; a vendor has just the one, the school. */

const dayOf = (stamp: string) => new Date(stamp).toDateString();
const dayLabel = (stamp: string) =>
  dayOf(stamp) === new Date().toDateString()
    ? "Today"
    : new Date(stamp).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
const clockLabel = (stamp: string) =>
  new Date(stamp).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });

export function VendorChatPage() {
  return (
    <Suspense fallback={loading}>
      <Chat />
    </Suspense>
  );
}

function Chat() {
  const { client, view, error } = useVendors();
  const params = useSearchParams();
  const path = usePathname();
  const { school } = useDemo();
  const [query, setQuery] = useState("");
  return (
    <Gate view={view} error={error}>
      {(view) => {
        if (!view.canMessage)
          return (
            <Empty>
              Conversations with vendors are private to the school and the
              vendor.
            </Empty>
          );
        const about = params.get("order") ?? "";
        if (view.side === "vendor")
          return (
            <div className="pk-stack">
              <SampleNote client={client} />
              {view.me && (
                <div className="vendor-chat-solo">
                  <Thread
                    key={view.me.id + about}
                    vendor={view.me}
                    title={school.name}
                    subtitle="School office"
                    about={about}
                    view={view}
                    client={client}
                  />
                </div>
              )}
            </div>
          );
        const selected = view.vendors.find(
          (item) => item.id === params.get("vendor"),
        );
        const term = query.trim().toLowerCase();
        // The latest conversation first, then vendors not written to yet.
        const listed = view.vendors
          .filter((item) =>
            [item.company, item.name, item.category]
              .join(" ")
              .toLowerCase()
              .includes(term),
          )
          .sort(
            (a, b) =>
              b.lastMessageAt.localeCompare(a.lastMessageAt) ||
              a.company.localeCompare(b.company),
          );
        const open = (id: string) =>
          window.history.replaceState(
            null,
            "",
            path + (id ? "?vendor=" + id : ""),
          );
        return (
          <div className="pk-stack">
            <SampleNote client={client} />
            <div
              className="msg-workspace"
              data-view={selected ? "thread" : "list"}
            >
              <section className="msg-list-pane dash-card" aria-label="Vendors">
                <label className="inline-search msg-search">
                  <Search size={16} aria-hidden="true" />
                  <span className="sr-only">Search vendors</span>
                  <input
                    type="search"
                    placeholder="Search vendors"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                {listed.length ? (
                  <ul className="msg-conversations">
                    {listed.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="msg-conversation"
                          aria-current={
                            item.id === selected?.id ? "true" : undefined
                          }
                          data-unread={item.unread > 0 || undefined}
                          onClick={() => open(item.id)}
                        >
                          <Avatar name={item.company} size={38} />
                          <span className="msg-conversation-body">
                            <span className="msg-row">
                              <strong>{item.company}</strong>
                              {item.lastMessageAt && (
                                <time dateTime={item.lastMessageAt}>
                                  {dayLabel(item.lastMessageAt) === "Today"
                                    ? clockLabel(item.lastMessageAt)
                                    : dayLabel(item.lastMessageAt).replace(
                                        / \d{4}$/,
                                        "",
                                      )}
                                </time>
                              )}
                            </span>
                            <span className="msg-row">
                              <span className="msg-preview">
                                {item.lastMessage
                                  ? (item.lastMessageMine ? "You: " : "") +
                                    item.lastMessage
                                  : item.category}
                              </span>
                              {item.unread > 0 && (
                                <span
                                  className="msg-badge"
                                  aria-label={item.unread + " unread"}
                                >
                                  {item.unread}
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>
                    {view.vendors.length
                      ? "No vendors match."
                      : "No vendors yet. Add one on the Vendors page."}
                  </Empty>
                )}
              </section>
              {selected ? (
                <Thread
                  key={selected.id + about}
                  vendor={selected}
                  title={selected.company}
                  subtitle={selected.name + " · " + selected.category}
                  about={about}
                  view={view}
                  client={client}
                  onBack={() => open("")}
                />
              ) : (
                <section className="msg-thread-pane dash-card">
                  <div className="msg-empty">
                    <h2>Choose a vendor</h2>
                    <p>Messages arrive live, both ways.</p>
                  </div>
                </section>
              )}
            </div>
          </div>
        );
      }}
    </Gate>
  );
}

/** Adds messages to the list: each once, oldest first. */
function merge(current: ChatMessage[], next: ChatMessage[]) {
  const all = new Map(current.map((item) => [item.id, item]));
  for (const item of next) all.set(item.id, item);
  return [...all.values()].sort((a, b) => a.seq - b.seq);
}

function Thread({
  vendor,
  title,
  subtitle,
  about,
  view,
  client,
  onBack,
}: {
  vendor: Vendor;
  title: string;
  subtitle: string;
  about: string;
  view: VendorsView;
  client: boolean;
  onBack?: () => void;
}) {
  const { role } = useDemo();
  const { toast, busy, act } = useAct(client);
  const connected = useVendorConnected();
  const asVendor = view.side === "vendor";
  const id = vendor.id;
  const [messages, setMessages] = useState<ChatMessage[] | undefined>(() =>
    client ? undefined : sampleMessages(id),
  );
  const [more, setMore] = useState(false);
  const [failure, setFailure] = useState("");
  const [draft, setDraft] = useState("");
  const [order, setOrder] = useState(about);
  const pane = useRef<HTMLOListElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Follow new messages while the reader is at the bottom; keep their place
  // when older ones are added above.
  const following = useRef(true);
  const heightBefore = useRef(0);

  useEffect(() => {
    if (!client) return;
    let live = true;
    const load = (first: boolean) =>
      vendorsServer
        .messages(id)
        .then((page) => {
          if (!live) return;
          setMessages((current) => {
            // Too much was missed while away: start again from the latest.
            const last = current?.[current.length - 1]?.seq ?? 0;
            const gap = page.more && (page.messages[0]?.seq ?? 0) > last;
            const sent = (current ?? []).filter((item) => !item.waiting);
            return gap ? page.messages : merge(sent, page.messages);
          });
          if (first) setMore(page.more);
          setFailure("");
        })
        .catch((error: Error) => live && setFailure(error.message));
    void load(true);
    const stop = onVendorEvent((event) => {
      if (event.type === "ready") void load(false);
      else if (event.vendor !== id) return;
      else if (event.type === "message")
        setMessages((current) => merge(current ?? [], [event.message]));
      else if (event.type === "read" && event.byVendor !== asVendor)
        setMessages((current) =>
          current?.map((item) =>
            item.fromVendor === asVendor && !item.readAt
              ? { ...item, readAt: event.at }
              : item,
          ),
        );
    });
    return () => {
      live = false;
      stop();
    };
  }, [client, id, asVendor]);

  // Whatever is on screen is read, once the tab is looked at.
  const waiting =
    messages?.findLast((item) => item.fromVendor !== asVendor && !item.readAt)
      ?.id ?? "";
  useEffect(() => {
    if (!client || !waiting) return;
    let sent = false;
    const read = () => {
      if (sent || document.visibilityState !== "visible") return;
      sent = true;
      vendorsServer
        .read(id)
        .then(() => {
          const at = new Date().toISOString();
          setMessages((current) =>
            current?.map((item) =>
              item.fromVendor !== asVendor && !item.readAt
                ? { ...item, readAt: at }
                : item,
            ),
          );
        })
        .catch(() => {
          sent = false;
        });
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [client, id, waiting, asVendor]);

  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    if (heightBefore.current) {
      element.scrollTop += element.scrollHeight - heightBefore.current;
      heightBefore.current = 0;
    } else if (following.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  const earlier = () =>
    void act(async () => {
      const page = await vendorsServer.messages(id, messages?.[0]?.seq);
      heightBefore.current = pane.current?.scrollHeight ?? 0;
      setMessages((current) => merge(page.messages, current ?? []));
      setMore(page.more);
    }, "");

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    void act(async () => {
      const message = await vendorsServer.send(id, body, order || undefined);
      following.current = true;
      setMessages((current) => merge(current ?? [], [message]));
      setDraft("");
      setOrder("");
    }, "").then(() => box.current?.focus());
  };

  const orders = view.orders.filter((item) => item.vendor === id);
  const choices = orders.filter((item) => !item.closed || item.id === order);
  return (
    <section
      className="msg-thread-pane dash-card"
      aria-label={"Chat with " + title}
    >
      {toast.element}
      <header className="msg-thread-head">
        {onBack && (
          <button
            type="button"
            className="icon-button msg-back"
            aria-label="Back to vendors"
            onClick={onBack}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
        )}
        <Avatar name={title} size={38} />
        <div className="msg-thread-title">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {client && (
          <span
            className="vendor-live"
            data-on={connected || undefined}
            role="status"
          >
            {connected ? "Live" : "Connecting…"}
          </span>
        )}
      </header>
      {!messages ? (
        failure ? (
          <Empty>{failure}</Empty>
        ) : (
          loading
        )
      ) : (
        <ol
          className="msg-thread"
          ref={pane}
          aria-label="Messages"
          aria-live="polite"
          tabIndex={0}
          onScroll={(event) => {
            const element = event.currentTarget;
            following.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              80;
          }}
        >
          {more && (
            <li>
              <button
                type="button"
                className="button button-outline vendor-earlier"
                disabled={busy}
                onClick={earlier}
              >
                Load earlier messages
              </button>
            </li>
          )}
          {!messages.length && (
            <li className="msg-empty">
              <p>No messages yet. Say hello to {title}.</p>
            </li>
          )}
          {messages.map((message, index) => {
            const own = message.fromVendor === asVendor;
            const divider =
              !index ||
              dayOf(message.createdAt) !== dayOf(messages[index - 1].createdAt);
            return (
              <li key={message.id} className={own ? "msg-own" : "msg-in"}>
                {divider && (
                  <span className="msg-day">{dayLabel(message.createdAt)}</span>
                )}
                <div className="msg-bubble">
                  {message.order && (
                    <Link
                      className="vendor-about"
                      href={
                        roleHref(role, "vendor-orders") +
                        "?order=" +
                        message.order.id
                      }
                    >
                      <Package size={13} aria-hidden="true" />
                      {message.order.number} · {message.order.title}
                    </Link>
                  )}
                  <p>{message.body}</p>
                  <span className="msg-meta">
                    {message.sender} ·{" "}
                    <time dateTime={message.createdAt}>
                      {clockLabel(message.createdAt)}
                    </time>
                    {own &&
                      (message.waiting
                        ? " · Waiting to be sent"
                        : message.readAt
                          ? " · Seen"
                          : " · Sent")}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {vendor.active ? (
        <form className="msg-composer" onSubmit={send}>
          <label htmlFor="vendor-draft" className="sr-only">
            Message {title}
          </label>
          <textarea
            id="vendor-draft"
            ref={box}
            rows={2}
            maxLength={2000}
            placeholder="Type a message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                event.shiftKey ||
                event.nativeEvent.isComposing
              )
                return;
              event.preventDefault();
              send();
            }}
          />
          <div className="msg-composer-bar">
            {choices.length ? (
              <label className="msg-inline-select vendor-about-select">
                <span className="sr-only">About an order</span>
                <select
                  value={order}
                  onChange={(event) => setOrder(event.target.value)}
                >
                  <option value="">Not about an order</option>
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.number} · {item.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="button button-primary"
              disabled={busy || !draft.trim()}
            >
              <Send size={15} aria-hidden="true" /> Send
            </button>
          </div>
        </form>
      ) : (
        <p className="msg-closed">
          This vendor is inactive. Make them active again to send messages.
        </p>
      )}
    </section>
  );
}

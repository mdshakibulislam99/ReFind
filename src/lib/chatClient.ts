import type { HandoverMessage } from "@/types/refind";

export interface ChatParticipant {
  userId: string;
  userName: string;
}

export interface CaseComment {
  id: string;
  authorId: string;
  authorName: string;
  isPoster: boolean;
  text: string;
  locationTip?: string | null;
  timestamp: string;
}

export type ChatServerEvent =
  | {
      type: "chat:message";
      reportId: string;
      message: HandoverMessage;
    }
  | {
      type: "chat:history";
      reportId: string;
      messages: HandoverMessage[];
    }
  | {
      type: "chat:presence";
      reportId: string;
      participants: ChatParticipant[];
    }
  | {
      type: "comment:added";
      reportId: string;
      comment: CaseComment;
    }
  | {
      type: "comment:deleted";
      reportId: string;
      commentId: string;
    };

export async function fetchAllChatThreads(): Promise<
  Record<string, HandoverMessage[]>
> {
  const res = await fetch("/api/chat/threads");
  if (!res.ok) {
    throw new Error("Could not load chat threads.");
  }
  const payload = (await res.json()) as {
    threads?: Record<string, HandoverMessage[]>;
  };
  return payload.threads ?? {};
}

export async function postChatMessage(
  reportId: string,
  message: HandoverMessage,
): Promise<HandoverMessage> {
  const res = await fetch(
    `/api/chat/threads/${encodeURIComponent(reportId)}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
    },
  );
  const payload = (await res.json()) as {
    message?: HandoverMessage;
    error?: string;
  };
  if (!res.ok || !payload.message) {
    throw new Error(payload.error || "Could not send message.");
  }
  return payload.message;
}

export async function fetchCaseComments(
  reportId: string,
): Promise<CaseComment[]> {
  const res = await fetch(`/api/comments/${encodeURIComponent(reportId)}`);
  if (!res.ok) {
    throw new Error("Could not load comments.");
  }
  const payload = (await res.json()) as { comments?: CaseComment[] };
  return Array.isArray(payload.comments) ? payload.comments : [];
}

export async function postCaseComment(
  reportId: string,
  comment: CaseComment,
): Promise<CaseComment> {
  const res = await fetch(`/api/comments/${encodeURIComponent(reportId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(comment),
  });
  const payload = (await res.json()) as {
    comment?: CaseComment;
    error?: string;
  };
  if (!res.ok || !payload.comment) {
    throw new Error(payload.error || "Could not post comment.");
  }
  return payload.comment;
}

export async function deleteCaseComment(
  reportId: string,
  commentId: string,
  authorId: string,
): Promise<void> {
  const res = await fetch(
    `/api/comments/${encodeURIComponent(reportId)}/${encodeURIComponent(commentId)}?authorId=${encodeURIComponent(authorId)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || "Could not delete comment.");
  }
}

type EventListener = (event: ChatServerEvent) => void;

class RealtimeChatSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<EventListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private activeRoom: {
    reportId: string;
    userId: string;
    userName: string;
  } | null = null;
  private closed = false;

  connect() {
    if (typeof window === "undefined") return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.closed = false;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/ws/chat`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        if (this.activeRoom) {
          this.sendRaw({
            type: "chat:join",
            ...this.activeRoom,
          });
        }
      };

      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as ChatServerEvent;
          if (!parsed || typeof parsed.type !== "string") return;
          for (const listener of this.listeners) {
            listener(parsed);
          }
        } catch {
          // ignore malformed socket frame
        }
      };

      socket.onclose = () => {
        this.ws = null;
        if (this.closed) return;
        const delay = Math.min(10_000, 1000 * 2 ** this.reconnectAttempts);
        this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 5);
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
      };

      socket.onerror = () => {
        // close handler schedules reconnect
      };
    } catch {
      // ignore if WebSocket constructor is blocked
    }
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    this.connect();
    return () => {
      this.listeners.delete(listener);
    };
  }

  joinRoom(reportId: string, userId: string, userName: string) {
    this.activeRoom = { reportId, userId, userName };
    this.connect();
    this.sendRaw({
      type: "chat:join",
      reportId,
      userId,
      userName,
    });
  }

  leaveRoom(reportId: string) {
    if (this.activeRoom?.reportId === reportId) {
      this.activeRoom = null;
    }
    this.sendRaw({
      type: "chat:leave",
      reportId,
    });
  }

  private sendRaw(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  disconnect() {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

export const chatSocket = new RealtimeChatSocket();

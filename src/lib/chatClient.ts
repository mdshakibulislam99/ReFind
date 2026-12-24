import { isAndroidApp } from "@/lib/runtime";
import type { HandoverMessage, ReportClaim } from "@/types/refind";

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
      type: "claim:updated";
      claim: ReportClaim & { reportOwnerId?: string };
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

export function withProofViewer(
  url: string | null | undefined,
  viewerId: string,
): string | null {
  if (!url) return null;
  if (!url.startsWith("/api/claims/")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}viewerId=${encodeURIComponent(viewerId)}`;
}

export async function fetchMyServerClaims(
  viewerId: string,
): Promise<ReportClaim[]> {
  if (!viewerId || viewerId.startsWith("guest")) return [];
  const res = await fetch(
    `/api/claims?viewerId=${encodeURIComponent(viewerId)}`,
  );
  if (!res.ok) return [];
  const payload = (await res.json()) as { claims?: ReportClaim[] };
  return (payload.claims ?? []).map((c) => ({
    ...c,
    proofPhotoUrl: withProofViewer(c.proofPhotoUrl, viewerId),
    handoverPhotoUrl: withProofViewer(c.handoverPhotoUrl, viewerId),
    messages: (c.messages ?? []).map((m) => ({
      ...m,
      proofPhotoUrl: withProofViewer(m.proofPhotoUrl, viewerId),
    })),
  }));
}

export async function submitServerClaim(params: {
  reportId: string;
  reportOwnerId: string;
  claimantId: string;
  claimantName: string;
  answer: string;
  messageId: string;
  proofImageBase64?: string;
  proofMimeType?: string;
}): Promise<ReportClaim> {
  const res = await fetch("/api/claims/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    claim?: ReportClaim;
    error?: string;
  };
  if (!res.ok || !payload.claim) {
    throw new Error(payload.error || "Could not submit claim.");
  }
  return {
    ...payload.claim,
    proofPhotoUrl: withProofViewer(
      payload.claim.proofPhotoUrl,
      params.claimantId,
    ),
    handoverPhotoUrl: withProofViewer(
      payload.claim.handoverPhotoUrl,
      params.claimantId,
    ),
    messages: (payload.claim.messages ?? []).map((m) => ({
      ...m,
      proofPhotoUrl: withProofViewer(m.proofPhotoUrl, params.claimantId),
    })),
  };
}

export async function postServerClaimMessage(params: {
  claimId: string;
  senderId: string;
  senderName: string;
  text: string;
  suggestedMeetup?: string | null;
  proofImageBase64?: string;
  proofMimeType?: string;
  id?: string;
}): Promise<{ claim: ReportClaim; message: HandoverMessage }> {
  const res = await fetch(
    `/api/claims/${encodeURIComponent(params.claimId)}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    },
  );
  const payload = (await res.json()) as {
    claim?: ReportClaim;
    message?: HandoverMessage;
    error?: string;
  };
  if (!res.ok || !payload.claim || !payload.message) {
    throw new Error(payload.error || "Could not send claim message.");
  }
  return {
    claim: {
      ...payload.claim,
      proofPhotoUrl: withProofViewer(
        payload.claim.proofPhotoUrl,
        params.senderId,
      ),
      handoverPhotoUrl: withProofViewer(
        payload.claim.handoverPhotoUrl,
        params.senderId,
      ),
      messages: (payload.claim.messages ?? []).map((m) => ({
        ...m,
        proofPhotoUrl: withProofViewer(m.proofPhotoUrl, params.senderId),
      })),
    },
    message: {
      ...payload.message,
      proofPhotoUrl: withProofViewer(
        payload.message.proofPhotoUrl,
        params.senderId,
      ),
    },
  };
}

export async function updateServerClaimStatus(params: {
  claimId: string;
  actorId: string;
  actorName: string;
  status: "approved" | "rejected" | "resolved";
  handoverImageBase64?: string;
  handoverMimeType?: string;
  handoverNote?: string;
}): Promise<{ claim: ReportClaim; handoverCode: string | null }> {
  const res = await fetch(
    `/api/claims/${encodeURIComponent(params.claimId)}/status`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    },
  );
  const payload = (await res.json()) as {
    claim?: ReportClaim;
    handoverCode?: string | null;
    error?: string;
  };
  if (!res.ok || !payload.claim) {
    throw new Error(payload.error || "Could not update claim status.");
  }
  return {
    claim: {
      ...payload.claim,
      proofPhotoUrl: withProofViewer(
        payload.claim.proofPhotoUrl,
        params.actorId,
      ),
      handoverPhotoUrl: withProofViewer(
        payload.claim.handoverPhotoUrl,
        params.actorId,
      ),
      messages: (payload.claim.messages ?? []).map((m) => ({
        ...m,
        proofPhotoUrl: withProofViewer(m.proofPhotoUrl, params.actorId),
      })),
    },
    handoverCode: payload.handoverCode ?? null,
  };
}

export async function fetchAllChatThreads(): Promise<
  Record<string, HandoverMessage[]>
> {
  if (isAndroidApp) return {};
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
  private registeredUser: { userId: string; userName: string } | null = null;
  private activeRoom: {
    reportId: string;
    userId: string;
    userName: string;
  } | null = null;
  private closed = false;

  connect() {
    if (isAndroidApp) return;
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
        if (this.registeredUser) {
          this.sendRaw({
            type: "chat:register",
            ...this.registeredUser,
          });
        }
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

  registerUser(userId: string, userName: string) {
    this.registeredUser = { userId, userName };
    this.connect();
    this.sendRaw({
      type: "chat:register",
      userId,
      userName,
    });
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
    this.registeredUser = { userId, userName };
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

import type { Message } from "../types";
import { latestMessageId } from "./messages";

export type SyncMode = "initial" | "catch-up";

export interface RoomSyncDeps {
    joinRoom(roomId: number): Promise<void>;
    fetchLatest(roomId: string): Promise<{ data: Message[]; nextCursor: number | null }>;
    fetchAfter(roomId: string, afterMessageId: number): Promise<{ data: Message[]; hasMore: boolean }>;
    // False once the user has opened another room (or reopened this one); results are dropped.
    isCurrent(): boolean;
    knownLatestMessageId(): number | null;
    applyLatestPage(page: { data: Message[]; nextCursor: number | null }): void;
    applyNewerMessages(messages: Message[]): void;
    onJoinFailed(error: unknown): void;
}

// Subscribe first, then fetch: once joinRoom is acked every newly stored message arrives
// live, so the fetch only has to cover what was stored before that point.
export const syncRoom = async (roomId: string, mode: SyncMode, deps: RoomSyncDeps): Promise<void> => {
    try {
        await deps.joinRoom(Number(roomId));
    } catch (error) {
        // Still load history; the next reconnect retries the subscription.
        deps.onJoinFailed(error);
    }
    if (!deps.isCurrent()) return;

    let afterMessageId = mode === "catch-up" ? deps.knownLatestMessageId() : null;
    if (afterMessageId === null) {
        const page = await deps.fetchLatest(roomId);
        if (deps.isCurrent()) deps.applyLatestPage(page);
        return;
    }

    let hasMore = true;
    while (hasMore) {
        const page = await deps.fetchAfter(roomId, afterMessageId);
        if (!deps.isCurrent()) return;
        deps.applyNewerMessages(page.data);
        const pageLatest = latestMessageId(page.data);
        hasMore = page.hasMore && pageLatest !== null;
        if (pageLatest !== null) afterMessageId = pageLatest;
    }
};

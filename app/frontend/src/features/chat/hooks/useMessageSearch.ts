import { useRef, useState } from "react";
import { chatApi } from "../api/chatApi";
import type { Message } from "../types";

// The search API rejects shorter queries.
export const MIN_SEARCH_LENGTH = 2;

export const useMessageSearch = (roomId: string) => {
    // null until the first search completes, so "no results" is not shown too early.
    const [results, setResults] = useState<Message[] | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const latestRequest = useRef(0);

    const search = async (text: string) => {
        const query = text.trim();
        if (query.length < MIN_SEARCH_LENGTH) return;

        const request = ++latestRequest.current;
        const isLatest = () => latestRequest.current === request;
        setIsSearching(true);
        setError(null);
        try {
            const found = await chatApi.searchMessages(query, roomId);
            if (isLatest()) setResults(found);
        } catch (cause) {
            console.error("Failed to search messages", cause);
            if (isLatest()) setError("Search failed. Try again.");
        } finally {
            if (isLatest()) setIsSearching(false);
        }
    };

    return { results, isSearching, error, search };
};

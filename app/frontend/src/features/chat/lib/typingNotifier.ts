export interface TypingNotifier {
    keystroke(): void;
    stop(): void;
}

// Reports only the start and the end of typing, not every keystroke: the server checks
// room membership for each event it relays.
export const createTypingNotifier = (
    notify: (isTyping: boolean) => void,
    idleMs = 1500,
): TypingNotifier => {
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const stop = () => {
        if (idleTimer === null) return;
        clearTimeout(idleTimer);
        idleTimer = null;
        notify(false);
    };

    const keystroke = () => {
        if (idleTimer === null) notify(true);
        else clearTimeout(idleTimer);
        idleTimer = setTimeout(stop, idleMs);
    };

    return { keystroke, stop };
};

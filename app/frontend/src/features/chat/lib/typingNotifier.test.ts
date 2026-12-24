import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTypingNotifier } from "./typingNotifier";

describe("createTypingNotifier", () => {
    const notify = vi.fn();
    beforeEach(() => {
        vi.useFakeTimers();
        notify.mockReset();
    });
    afterEach(() => vi.useRealTimers());

    it("reports the start once and the end after a pause", () => {
        const typing = createTypingNotifier(notify, 1500);
        typing.keystroke();
        vi.advanceTimersByTime(1000);
        typing.keystroke();
        vi.advanceTimersByTime(1000);
        expect(notify.mock.calls).toEqual([[true]]);

        vi.advanceTimersByTime(500);
        expect(notify.mock.calls).toEqual([[true], [false]]);
    });

    it("ends immediately on stop and reports nothing more", () => {
        const typing = createTypingNotifier(notify, 1500);
        typing.keystroke();
        typing.stop();
        vi.advanceTimersByTime(5000);
        expect(notify.mock.calls).toEqual([[true], [false]]);
    });

    it("stays silent when stopped without typing", () => {
        createTypingNotifier(notify).stop();
        expect(notify).not.toHaveBeenCalled();
    });
});

import { describe, expect, it } from "vitest";

import { resolveQuestionSwipe } from "../../../apps/web/lib/use-swipe-navigation";

const at = (x: number, y: number, time = 0) => ({ time, x, y });
const fits = { bottomVisible: true, topVisible: true };

describe("question swipes", () => {
  it("goes forward on swipe up and back on swipe down", () => {
    expect(resolveQuestionSwipe(at(100, 500), at(105, 380, 200), fits)).toBe("next");
    expect(resolveQuestionSwipe(at(100, 300), at(95, 430, 200), fits)).toBe("previous");
  });

  it("leaves scrolling, taps and sideways gestures alone", () => {
    expect(resolveQuestionSwipe(at(100, 500), at(100, 380, 200), { bottomVisible: false, topVisible: true })).toBeNull();
    expect(resolveQuestionSwipe(at(100, 300), at(100, 430, 200), { bottomVisible: true, topVisible: false })).toBeNull();
    expect(resolveQuestionSwipe(at(100, 500), at(100, 470, 100), fits)).toBeNull();
    expect(resolveQuestionSwipe(at(100, 500), at(260, 420, 200), fits)).toBeNull();
    expect(resolveQuestionSwipe(at(100, 500), at(100, 300, 1500), fits)).toBeNull();
  });
});

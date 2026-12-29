import { afterEach, describe, expect, it, vi } from "vitest";
import { client } from "../../../lib/axios";
import { userApi } from "./userApi";

describe("userApi.uploadAvatar", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts multipart form data to /users/avatar and returns avatarUrl", async () => {
    const postSpy = vi
      .spyOn(client, "post")
      .mockResolvedValue({ data: { avatarUrl: "/uploads/avatars/me.png" } });
    const file = new File(["img"], "me.png", { type: "image/png" });

    const avatarUrl = await userApi.uploadAvatar(file);

    expect(avatarUrl).toBe("/uploads/avatars/me.png");
    expect(postSpy).toHaveBeenCalledWith(
      "/users/avatar",
      expect.any(FormData),
      { headers: { "Content-Type": "multipart/form-data" } },
    );
  });
});

import { NextResponse } from "next/server";

import { readPollImage } from "../../../../lib/poll-image-store";

// No sign-in: guests of open polls see these, and the file names are content hashes that cannot be guessed.
export async function GET(_request: Request, context: { params: { name: string } }) {
  const image = await readPollImage(context.params.name);

  if (!image) {
    return NextResponse.json({ error: "Poll image not found." }, { status: 404 });
  }

  return new Response(new Uint8Array(image.bytes), {
    headers: {
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Type": image.contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

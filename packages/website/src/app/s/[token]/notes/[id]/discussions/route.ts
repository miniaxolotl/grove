import { discussionRead } from "@lib/shared/shared-discussions";
import { uuidSchema } from "@lib/shared/contracts";
import { boundedRequestBody } from "@/lib/request-body";
import { PublicReadError, readPublicDiscussion } from "@/lib/public-sharing";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string; id: string }> },
) {
  const headers: Record<string, string> = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };
  try {
    const { token, id } = await params;
    const text = await boundedRequestBody(request.body, 1024);
    if (text === null) return Response.json({}, { headers, status: 413 });
    const input = discussionRead.safeParse(JSON.parse(text));
    if (!input.success || !uuidSchema.safeParse(id).success)
      return Response.json({}, { headers, status: 400 });
    return Response.json(
      await readPublicDiscussion(token, id, input.data, request.signal),
      { headers },
    );
  } catch (error) {
    if (error instanceof PublicReadError && error.retryAfter)
      headers["Retry-After"] = error.retryAfter;
    return Response.json(
      {},
      {
        headers,
        status:
          error instanceof PublicReadError
            ? error.status
            : error instanceof SyntaxError
              ? 400
              : 503,
      },
    );
  }
}

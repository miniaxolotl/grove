import { auth } from "@clerk/nextjs/server";
import { type NextRequest } from "next/server";
import { site } from "@/lib/site";
import { showBilling } from "@/lib/flags";
import { boundedProofingBody, proofingRoute } from "@/lib/writing/bff";
import { requestBodyLimit } from "@lib/shared/limits";
import { apiOrigin } from "@/lib/api-origin";

export const maxDuration = 180;

const allowed =
  /^(me|ask|relationships\/(?:search|(?:note|notebook)\/[0-9a-f-]+\/(?:review|retry))|conversations(?:\/[0-9a-f-]+(?:\/turns(?:\/[0-9a-f-]+\/(?:apply|undo))?)?)?|models(?:\/test)?|briefs(?:\/refresh)?|projects(?:\/[0-9a-f-]+(?:\/(?:share|lifecycle|archive|restore|delete))?)?|memories(?:\/(?:search|delete|[0-9a-f-]+(?:\/(?:revisions(?:\/[1-9][0-9]*)?|archive|restore|reprocess|share))?))?|shares\/[0-9a-f-]+(?:\/rotate)?|recall|connect\/[0-9a-f-]+(?:\/(?:approve|cancel))?|connections(?:\/[0-9a-f-]+)?|keys|account\/(?:settings|export|delete|usage))$/;
async function forward(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const headers = { "Cache-Control": "private, no-store" };
  const fail = (status: number, message: string) =>
    Response.json(
      { success: false, error: { code: "request_failed", message } },
      { status, headers },
    );
  if (!process.env.CLERK_SECRET_KEY || !process.env.GROVE_API_URL)
    return fail(503, "Grove account services are not configured yet");
  const session = await auth();
  if (!session.userId) return fail(401, "Sign in to Grove to continue");
  if (
    !["GET", "HEAD"].includes(request.method) &&
    request.headers.get("origin") !== site.url
  )
    return fail(403, "Request origin is not allowed");
  const path = (await context.params).path.join("/");
  const proofing = proofingRoute(path, request.method);
  const commentRoute =
    request.method === "GET"
      ? /^memories\/[0-9a-f-]+\/comments(?:\/[0-9a-f-]+)?$/.test(path)
      : request.method === "POST" &&
        /^memories\/[0-9a-f-]+\/comments$/.test(path);
  const linkPreview =
    request.method === "GET" &&
    (/^link-previews\/(?:note|notebook)\/[0-9a-f-]+$/.test(path) ||
      /^linked-sections\/note\/[0-9a-f-]+(?:\/[0-9a-f-]+)?$/.test(path));
  if (
    proofing &&
    (!session.sessionId ||
      session.sessionId !== request.headers.get("X-Grove-Proofing-Session"))
  )
    return fail(401, "Writing session changed");
  const billing = /^(billing|billing\/(?:checkout|portal|trial))$/.test(path);
  const admin =
    path === "admin" || path === "admin/audit"
      ? request.method === "GET"
      : [
            "admin/accounts/search",
            "admin/accounts/browse",
            "admin/accounts/details",
            "admin/usage",
          ].includes(path)
        ? request.method === "POST"
        : ["admin/accounts", "admin/accounts/support"].includes(path) &&
            request.method === "PATCH"
          ? true
          : path === "admin/accounts/trial-reset" && request.method === "POST";
  if (billing && process.env.BILLING_CONFIGURED !== "true")
    return fail(404, "Route not found");
  if (billing && !(await showBilling())) return fail(404, "Route not found");
  const media =
    /^memories\/[0-9a-f-]+\/(?:media\/[0-9a-f-]+(?:\/transcript)?|archive-file)$/.test(
      path,
    ) || /^speech\/[0-9a-f-]+\/audio$/.test(path);
  const importFile =
    /^import-batches\/[0-9a-f-]+\/files\/[0-9a-f-]+(?:\/original)?$/.test(path);
  const importRoute =
    /^(?:import-batches|import-batches\/[0-9a-f-]+(?:\/(?:prepare|confirm|cancel|suggest|placement|conversation|notes\/[0-9a-f-]+))?)$/.test(
      path,
    );
  const importSuggestionRoute =
    request.method === "GET"
      ? /^import-suggestions\/[0-9a-f-]+$/.test(path)
      : request.method === "POST" &&
        /^import-suggestions\/[0-9a-f-]+\/cancel$/.test(path);
  const conversationCancelRoute =
    request.method === "POST" &&
    /^conversations\/[0-9a-f-]+\/turns\/[0-9a-f-]+\/cancel$/.test(path);
  const chatDocumentFile =
    /^conversations\/[0-9a-f-]+\/documents\/[0-9a-f-]+(?:\/original)?$/.test(
      path,
    );
  const chatDocumentRoute =
    /^conversations\/[0-9a-f-]+\/documents(?:\/(?:accept|import|[0-9a-f-]+\/passages))?$/.test(
      path,
    );
  const noteDocumentRoute =
    /^memories\/[0-9a-f-]+\/document-sources(?:\/[0-9a-f-]+\/original)?$/.test(
      path,
    );
  const speech =
    /^(?:memories\/[0-9a-f-]+\/speech|speech\/[0-9a-f-]+(?:\/cancel)?)$/.test(
      path,
    );
  const recordingLengths =
    request.method === "GET" &&
    /^memories\/[0-9a-f-]+\/recording-lengths$/.test(path);
  if (
    !media &&
    !importFile &&
    !chatDocumentFile &&
    !chatDocumentRoute &&
    !noteDocumentRoute &&
    !importRoute &&
    !importSuggestionRoute &&
    !conversationCancelRoute &&
    !billing &&
    !admin &&
    !proofing &&
    !linkPreview &&
    !commentRoute &&
    !(path === "shared-discussions" && request.method === "POST") &&
    !speech &&
    !recordingLengths &&
    !allowed.test(path) &&
    !(
      ["GET", "POST"].includes(request.method) &&
      /^memories\/daily\/\d{4}-\d{2}-\d{2}$/.test(path)
    ) &&
    !/^memories\/[0-9a-f-]+\/(?:edit|organize)$/.test(path) &&
    !/^(ask-tools|conversations\/[0-9a-f-]+\/tools)$/.test(path) &&
    path !== "conversations/search" &&
    !/^files\/(?:search|storage|locations|preview)$/.test(path) &&
    !/^(projects\/(?:catalog|[0-9a-f-]+\/organize)|assistance(?:\/[0-9a-f-]+(?:\/(?:apply|undo|review))?)?|notebook-visits|exports|imports|tasks(?:\/[0-9a-f-]+(?:\/(?:cancel|retry|download))?)?)$/.test(
      path,
    )
  )
    return fail(404, "Route not found");
  const token = await session.getToken();
  if (!token) return fail(401, "Sign in to Grove to continue");
  let origin: URL;
  try {
    origin = apiOrigin(process.env.GROVE_API_URL);
  } catch {
    return fail(503, "Invalid API configuration");
  }
  try {
    const binary =
      (media || importFile || chatDocumentFile) && request.method === "PUT";
    const maximum = 3 * 1024 * 1024;
    if (binary && Number(request.headers.get("content-length")) > maximum)
      return fail(413, "Files must be 3 MiB or smaller");
    let received = 0;
    const content = binary
      ? request.body?.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              received += chunk.byteLength;
              if (received > maximum) throw new Error("media_too_large");
              controller.enqueue(chunk);
            },
          }),
        )
      : ["GET", "HEAD"].includes(request.method)
        ? undefined
        : await boundedProofingBody(
            request.body,
            proofing ? 16_384 : requestBodyLimit(path),
          );
    if (content === null) return fail(413, "Request body is too large");
    const target = new URL(`/v1/${path}`, origin.origin);
    if (commentRoute && request.method === "GET" && !path.endsWith("/comments"))
      for (const key of ["page", "version"]) {
        const value = request.nextUrl.searchParams.get(key);
        if (value !== null) target.searchParams.set(key, value);
      }
    if (linkPreview && request.nextUrl.searchParams.has("revision")) {
      const revisions = request.nextUrl.searchParams.getAll("revision");
      if (revisions.length !== 1)
        return fail(400, "Use one revision per preview");
      target.searchParams.set("revision", revisions[0]);
    }
    if (path === "projects/catalog")
      for (const key of ["status", "limit", "cursor"])
        if (request.nextUrl.searchParams.has(key))
          target.searchParams.set(key, request.nextUrl.searchParams.get(key)!);
    if (
      (media || recordingLengths) &&
      request.nextUrl.searchParams.has("version")
    )
      target.searchParams.set(
        "version",
        request.nextUrl.searchParams.get("version")!,
      );
    if (path === "projects" && request.nextUrl.searchParams.has("status"))
      target.searchParams.set(
        "status",
        request.nextUrl.searchParams.get("status")!,
      );
    const after = request.nextUrl.searchParams.get("after");
    if (path === "conversations" && after)
      target.searchParams.set("after", after);
    if ((path.startsWith("import-batches/") || chatDocumentRoute) && after)
      target.searchParams.set("after", after);
    if (path === "tasks" && request.nextUrl.searchParams.has("projectId"))
      target.searchParams.set(
        "projectId",
        request.nextUrl.searchParams.get("projectId")!,
      );
    const upstream = await fetch(target, {
      method: request.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(proofing ? { Origin: site.url, "X-Grove-Telemetry": "off" } : {}),
        ...(path === "proofing/check"
          ? {
              "X-Grove-Proofing-Mode":
                request.headers.get("X-Grove-Proofing-Mode") ?? "manual",
            }
          : {}),
        ...(media && request.headers.get("range")
          ? { Range: request.headers.get("range")! }
          : {}),
        "Content-Type": binary
          ? (request.headers.get("content-type") ?? "application/octet-stream")
          : "application/json",
        ...(binary
          ? {
              "Content-Length": request.headers.get("content-length") ?? "0",
              "X-Grove-Note-Version":
                request.headers.get("x-grove-note-version") ?? "0",
              "X-Grove-Content-Sha256":
                request.headers.get("x-grove-content-sha256") ?? "",
              ...(importFile || chatDocumentFile
                ? {
                    "X-Grove-Filename":
                      request.headers.get("x-grove-filename") ?? "",
                  }
                : {}),
            }
          : {}),
        ...([
          request.headers.get("DNT"),
          request.headers.get("Sec-GPC"),
        ].includes("1") || request.headers.get("X-Grove-Telemetry") === "off"
          ? { "X-Grove-Telemetry": "off" }
          : {}),
      },
      body: content,
      ...(binary ? { duplex: "half" } : {}),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(
          media ||
            importFile ||
            chatDocumentFile ||
            noteDocumentRoute ||
            path.endsWith("/documents/accept") ||
            path.endsWith("/suggest") ||
            /^(conversations\/[0-9a-f-]+\/turns|tasks\/[0-9a-f-]+\/download)$/.test(
              path,
            )
            ? 175000
            : path === "account/export" || path === "ask"
              ? 60000
              : 15000,
        ),
      ]),
    });
    const outgoing = new Headers(headers);
    for (const name of [
      "content-type",
      "content-disposition",
      "content-security-policy",
      "content-length",
      "content-range",
      "accept-ranges",
      "retry-after",
    ]) {
      const value = upstream.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outgoing,
    });
  } catch {
    return fail(503, "Grove is temporarily unavailable. Please retry.");
  }
}
export {
  forward as GET,
  forward as HEAD,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
};

export const proofingRoute = (path: string, method: string) =>
  (path === "proofing/consent" && (method === "GET" || method === "PUT")) ||
  (path === "proofing/check" && method === "POST");

export { boundedRequestBody as boundedProofingBody } from "../request-body";

export const wordChoiceRoute = (path: string, method: string) =>
  (path === "word-choices/consent" &&
    (method === "GET" || method === "POST")) ||
  (path === "word-choices/requests" && method === "POST") ||
  (method === "GET" && /^word-choices\/requests\/[0-9a-f-]{36}$/.test(path)) ||
  (method === "POST" &&
    /^word-choices\/requests\/[0-9a-f-]{36}\/cancel$/.test(path));

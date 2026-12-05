export class RequestBodyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function readRequestBody(request: Request, maxBytes: number): Promise<Buffer> {
  const declaredBytes = request.headers.get("content-length");
  if (declaredBytes && Number(declaredBytes) > maxBytes) {
    throw new RequestBodyError("Requête trop volumineuse.", 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestBodyError("Requête vide.", 400);

  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyError("Requête trop volumineuse.", 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError("Impossible de lire la requête.", 400);
  } finally {
    reader.releaseLock();
  }
}

export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new RequestBodyError("Format non autorisé.", 415);
  }
  const body = await readRequestBody(request, maxBytes);
  try {
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new Error("Objet JSON attendu.");
    }
    return data as Record<string, unknown>;
  } catch {
    throw new RequestBodyError("Requête invalide.", 400);
  }
}
